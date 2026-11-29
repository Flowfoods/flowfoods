import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import type { PrismaClient } from '@prisma/client';
import { encerrarSessao, entrarComSenha, gravarPreferenciaDeAjuda } from '@/lib/erp/credenciais';
import { doParceiro } from '@/lib/erp/tenant';
import { limparParceiros, perfilDoBanco } from '../tests/erp-db-apoio';

export async function prepararCompra(db: PrismaClient, slug: string, emails: string[], senha: string) {
  const parceiro = await db.parceiroFlow.create({ data: { slug, nome: 'Rede sintética de recebimento', status: 'ATIVO' } });
  const parceiroId = parceiro.id;
  const cliente = doParceiro(parceiroId, db);
  const loja = await cliente.loja.create({ data: { parceiroId, nome: 'Loja do pedido', slug: 'unidade-a' } });
  const vizinha = await cliente.loja.create({ data: { parceiroId, nome: 'Loja vizinha', slug: 'unidade-b' } });
  const fornecedor = await cliente.fornecedor.create({ data: { parceiroId, nome: 'Fornecedor de teste' } });
  const insumo = await cliente.insumo.create({ data: { parceiroId, nome: 'Embalagem de teste', tipo: 'EMBALAGEM', unidade: 'UN',
    conteudoMilesimos: 1000, precoEmbalagemCentavos: 200 } });

  // A loja já concluiu a abertura e está com saldo zero antes das operações da jornada.
  const abertura = new Date('2020-01-01T12:00:00Z');
  await cliente.contagem.create({ data: { parceiroId, lojaId: loja.id, tipo: 'ABERTURA', status: 'FECHADA',
    desfecho: 'APLICADA', referenciaEm: abertura, fechadaEm: abertura, valorTotalCentavos: 0 } });
  await cliente.saldoEstoque.create({ data: { parceiroId, lojaId: loja.id, insumoId: insumo.id, quantidadeMilesimos: 0 } });

  const senhaHash = await hash(senha, 8);
  const pessoas = [
    { nome: 'Gerente de compras', lojaId: loja.id, leitura: false },
    { nome: 'Leitora de compras', lojaId: loja.id, leitura: true },
    { nome: 'Gerente da vizinha', lojaId: vizinha.id, leitura: false },
  ];
  for (const [i, pessoa] of pessoas.entries()) {
    const usuario = await db.usuarioErp.create({ data: { email: emails[i], nome: pessoa.nome, senhaHash, senhaDefinidaEm: new Date() } });
    await db.acessoParceiro.create({ data: { usuarioId: usuario.id, parceiroId, redeInteira: false, lojaIds: [pessoa.lojaId],
      perfilBase: pessoa.leitura ? 'OPERADOR' : 'GERENTE', permissoesExtras: pessoa.leitura ? ['compras.ver'] : [] } });
  }
  // O gerente já escolheu desligar as dicas no primeiro acesso. O restante da jornada começa em outra sessão.
  const opcoes = { base: db };
  const sessao = await entrarComSenha({ email: emails[0], senha, ip: '127.0.0.1' }, opcoes);
  if (!sessao.ok) throw new Error('Não foi possível iniciar a sessão de preparação do gerente.');
  try {
    const resposta = await gravarPreferenciaDeAjuda(sessao.token, { tipo: 'dicas', ligadas: false }, opcoes);
    if (!resposta.ok) throw new Error('A escolha de dicas do gerente não foi gravada.');
  } finally {
    await encerrarSessao(sessao.token, opcoes);
  }
  return { cliente, loja, vizinha, insumo, fornecedor };
}

export function identidades() {
  const id = randomUUID();
  return {
    slug: 'qa-recebimento-' + id,
    emails: ['gerente', 'leitora', 'vizinha'].map(papel => papel + '-' + id + '@example.invalid'),
    senha: randomUUID(),
  };
}

export async function limparCompra(db: PrismaClient, slug: string, emails: string[]) {
  const parceiro = await db.parceiroFlow.findUnique({ where: { slug } });
  if (parceiro) {
    const where = { parceiroId: parceiro.id };
    await db.$transaction([db.sessaoErp.deleteMany({ where }), db.acessoParceiro.deleteMany({ where })]);
    await limparParceiros(db, await perfilDoBanco(db), [parceiro.id]);
  }
  await db.usuarioErp.deleteMany({ where: { email: { in: emails } } });
}
