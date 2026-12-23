'use server';

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { tipoPelosBytes, TIPOS_DE_FOTO } from '@/lib/erp/foto';
import { lerDinheiro } from '@/lib/erp/unidades';
import { solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { etapasCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';

const limiteFoto = 240 * 1024;
const recusar = (mensagem: string) => ({ ok: false, mensagem });

function texto(dados: FormData, campo: string) {
  const valores = dados.getAll(campo);
  return valores.length === 1 && typeof valores[0] === 'string' ? valores[0].trim() : '';
}

async function lerFoto(dados: FormData) {
  const arquivos = dados.getAll('foto');
  if (dados.has('fotoExemplo')) {
    // O formulário só escolhe o exemplo. Nunca aceite um caminho fornecido pelo navegador.
    const jpg = await readFile(join(process.cwd(), 'public', 'catalogo-test', 'sanduiche.jpg'));
    if (createHash('sha256').update(jpg).digest('hex') !== '1bab66ed6622f804f2acd305bfa2e27c1858cb45d9e970259bbe2ea9d3e1b6c2') return null;
    arquivos.push(new File([new Uint8Array(jpg)], 'sanduiche.jpg', { type: 'image/jpeg' }));
  }
  if (!arquivos.length || (arquivos.length === 1 && arquivos[0] === '')) return undefined;
  const [foto] = arquivos;
  if (arquivos.length !== 1 || typeof foto === 'string') return null;
  if (!foto.size && !foto.name) return undefined;
  if (!foto.size || foto.size > limiteFoto) return null;
  const bytes = Buffer.from(await foto.arrayBuffer());
  const tipo = tipoPelosBytes(bytes);
  if (bytes.length !== foto.size || (tipo !== 'jpg' && tipo !== 'png')) return null;
  if (foto.type !== TIPOS_DE_FOTO[tipo] && !(tipo === 'jpg' && foto.type === 'image/jpg')) return null;
  return `data:${TIPOS_DE_FOTO[tipo]};base64,${bytes.toString('base64')}`;
}

export async function solicitarEtapaCatalogo(slug: string, ofertaId: string, etapa: number, dados: FormData) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'fichas.editar');
  exigirPermissao(ctx, 'precos.editar');
  exigirPermissao(ctx, 'integracao.ver');
  if (!(dados instanceof FormData) || !Number.isInteger(etapa) || !etapasCatalog[etapa - 1]) {
    return recusar('Confira a etapa do catálogo TEST.');
  }
  const confirmacao = texto(dados, 'confirmado');
  if (dados.has('fotoExemplo') && (etapa !== 3 || dados.get('confirmado') !== 'sim'
    || dados.getAll('fotoExemplo').length !== 1 || dados.get('fotoExemplo') !== 'sanduiche' || dados.has('foto'))) {
    return recusar('Escolha apenas a foto de exemplo ou um arquivo na etapa de complementos.');
  }
  const retomada = etapa === 1 && confirmacao === 'retomar-categoria';
  const reconferir = etapa === 2 && confirmacao === 'conferir-foto';
  const conferirSimples = reconferir || (etapa === 2 && confirmacao === 'conferir-simples');
  const reconferirPreco = etapa === 4 && confirmacao === 'reconferir-preco';
  const conferirPreco = reconferirPreco || (etapa === 4 && confirmacao === 'conferir-preco');
  const conferirPausa = (etapa === 6 && confirmacao === 'conferir-pausa') ||
    (etapa === 7 && confirmacao === 'conferir-pausa-simples');
  if (conferirPausa && dados.get('confirmado') !== confirmacao) return recusar('Confira a confirmação de leitura da pausa.');
  if (conferirPreco && dados.get('confirmado') !== confirmacao) return recusar('Confira a confirmação de leitura do preço.');
  if ((conferirSimples || conferirPreco || conferirPausa) && Array.from(dados.keys()).some(campo => campo !== 'confirmado')) {
    return recusar('Para conferir o item, use apenas a confirmação de leitura.');
  }
  const conferir = (etapa === 1 && confirmacao === 'conferir-categoria') || conferirSimples || conferirPreco || conferirPausa;
  const confirmado = confirmacao === 'sim' || retomada || conferir;
  if (!confirmado) return recusar('Confirme a alteração no iFood TEST.');

  let entrada: unknown = reconferir || reconferirPreco ? { reconferir: true }
    : conferir ? { conferir: true } : retomada ? { retomar: true } : {};
  if (!conferir && etapa >= 2 && etapa <= 5) {
    const preco = texto(dados, 'preco');
    const centavos = /^\d{1,3}(,\d{1,2})?$/.test(preco) ? lerDinheiro(preco) : null;
    if (centavos === null || centavos < 1 || centavos > 99999) return recusar('Informe um preço entre R$ 0,01 e R$ 999,99.');
    entrada = { centavos };
    if (etapa <= 3) {
      const nome = texto(dados, 'nome');
      const descricao = texto(dados, 'descricao');
      if (!nome || nome.length > 100 || !descricao || descricao.length > 500 || /[\p{Cc}\p{Cf}<>]/u.test(nome + descricao)) {
        return recusar('Confira o nome e a descrição. Use texto simples em uma linha.');
      }
      const foto = await lerFoto(dados).catch(() => null);
      if (foto === null) return recusar(dados.has('fotoExemplo')
        ? 'A foto de exemplo está indisponível. Desmarque a opção e escolha um arquivo.'
        : 'Escolha uma foto PNG ou JPG de até 240 KB.');
      entrada = { nome, descricao, centavos, ...(foto && { foto }) };
    }
  }
  try {
    const resposta = await solicitarGestaoCatalogTeste(ctx, ofertaId, etapa, entrada, confirmado);
    revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
    return { ok: resposta.ok, mensagem: resposta.mensagem };
  } catch {
    return recusar('A solicitação ficou sem confirmação. Atualize o andamento e confira o histórico antes de prosseguir.');
  }
}
