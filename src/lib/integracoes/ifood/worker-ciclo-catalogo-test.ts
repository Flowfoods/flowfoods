import type { PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/db';
import { doParceiro } from '@/lib/erp/tenant';
import { origemCicloCatalogo } from '../core/ciclo-catalogo-test';
import { ehAppIfoodDeTeste } from '../core/apps';
import { segredoCombinaComAmbiente } from '../core/campos';
import { exigirConfiguracao, integracaoIfoodAtiva } from '../core/cofre';
import { ServicoDeToken } from './auth';
import { executarCicloCatalogo } from './ciclo-catalogo-test';
import type { DependenciasLeituraOferta } from './consultar-oferta-ficha-test';
import { criarClienteIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import type { Transporte } from './transporte';

export async function processarCicloCatalogo(parceiroId: string, d: DependenciasLeituraOferta, banco?: PrismaClient) {
  const ativo = () => d.env.SERVICO_DA_INTEGRACAO === '1' && !!d.env.IFOOD_CATALOG_TEST_ALVO && integracaoIfoodAtiva(d.env);
  if (!ativo()) return;
  const c = doParceiro(parceiroId, banco);
  const tarefa = await c.transacao(async tx => {
    await tx.sql`UPDATE "CicloCatalogoTest" SET estado='INCERTO', motivo='interrompido'
      WHERE "parceiroId"=${parceiroId} AND estado='EXECUTANDO' AND "iniciadoEm"<clock_timestamp()-interval '5 minutes' RETURNING id`;
    await tx.sql`UPDATE "CicloCatalogoTest" SET estado='BLOQUEADO', motivo='expirou'
      WHERE "parceiroId"=${parceiroId} AND estado='PENDENTE' AND "solicitadoEm"<=clock_timestamp()-interval '2 minutes' RETURNING id`;
    const [linha] = await tx.sql<{id:string}>`SELECT id FROM "CicloCatalogoTest" WHERE "parceiroId"=${parceiroId}
      AND estado='PENDENTE' ORDER BY "solicitadoEm" LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!linha) return null;
    return tx.cicloCatalogoTest.update({ where: { id: linha.id }, data: { estado: 'EXECUTANDO' } });
  });
  if (!tarefa) return;
  const { id, plano, ofertaId, merchantId, usuarioId } = tarefa;
  const finalizar = (estado: string, motivo: string | null) => c.cicloCatalogoTest.updateMany({
    where: { id, estado: 'EXECUTANDO' }, data: { estado, motivo },
  });
  let passos = 0;
  let intencao: { indice: number; status: string } | undefined;
  const agora = d.agora ?? Date.now;
  const inicio = agora();
  async function registrar(passo: Record<string, string | boolean | number>) {
    const json = JSON.stringify({ ...passo, em: new Date().toISOString() });
    const [r] = await c.sql`UPDATE "CicloCatalogoTest" SET passos=passos || jsonb_build_array(${json}::jsonb)
      WHERE "parceiroId"=${parceiroId} AND id=${id} AND estado='EXECUTANDO' AND plano=${plano}
      AND jsonb_array_length(passos)=${passos} AND "iniciadoEm">clock_timestamp()-interval '5 minutes' RETURNING id`;
    if (!r) throw new Error('Reserva encerrada.');
    passos++;
    intencao = passo.tipo === 'INTENCAO' ? { indice: Number(passo.indice), status: String(passo.status) } : undefined;
  }
  const vigente = async () => {
    if (!ativo() || !await (banco ?? prisma).user.findFirst({ where: { id: usuarioId, role: 'ADMIN' }, select: { id: true } })) return null;
    return c.transacao(async tx => {
      const atual = await origemCicloCatalogo(tx, ofertaId, usuarioId, d.env);
      if (atual?.plano !== plano || atual.o.merchantId !== merchantId) return null;
      const [ok] = await tx.sql`SELECT id FROM "CicloCatalogoTest" WHERE "parceiroId"=${parceiroId} AND id=${id}
        AND estado='EXECUTANDO' AND jsonb_array_length(passos)=${passos}
        AND "iniciadoEm">clock_timestamp()-interval '5 minutes'`;
      return ok ? atual : null;
    });
  };
  try {
    const origem = await vigente();
    if (!origem) return finalizar('BLOQUEADO', 'origem');
    const { o, alvos } = origem;
    const app = await d.buscarApp(o.appId);
    if (!app || app.id !== o.appId || !ehAppIfoodDeTeste(app) || !app.modulos.includes('MERCHANT') ||
      !segredoCombinaComAmbiente('TEST', app.nomeDoSegredo)) return finalizar('BLOQUEADO', 'aplicativo');
    exigirConfiguracao([app.nomeDoSegredo], d.env);
    const limitador = new Limitador(d.agora);
    const enviados = new Set<string>();
    let credencial: string | undefined, bloqueado = false, chamadas = 0;
    const transporte: Transporte = async p => {
      const caminho = new URL(p.url).pathname;
      if (bloqueado || !ativo() || ++chamadas > 210 || agora() - inicio > 280_000) throw new Error('Transporte indisponível.');
      if (caminho.startsWith('/authentication/')) {
        if (credencial) throw new Error('Sessão alterada.');
      } else {
        if (!credencial && p.metodo === 'GET' && caminho === CAMINHO_DAS_LOJAS) credencial = p.cabecalhos.Authorization;
        if (!credencial || p.cabecalhos.Authorization !== credencial) throw new Error('Autorização alterada.');
        if (p.metodo !== 'GET') {
          // Falha na verificação de autoridade encerra também as leituras seguintes.
          bloqueado = true;
          const i = intencao?.indice, status = intencao?.status;
          if (i === undefined || ![0,1,2,3].includes(i) || (status !== 'AVAILABLE' && status !== 'UNAVAILABLE')) {
            throw new Error('Intenção de catálogo ausente.');
          }
          const corpo = i === 0 ? { optionId: alvos.opcao, status } : { itemId: alvos.itens[i-1].id, status };
          if (!caminho.endsWith(i === 0 ? '/options/status' : '/items/status') || p.corpo !== JSON.stringify(corpo)) {
            throw new Error('Destino divergente.');
          }
          const chave = JSON.stringify([caminho, p.corpo]);
          if (p.metodo !== 'PATCH' || !['items','options'].some(t => caminho === '/catalog/v2.0/merchants/' + merchantId + '/' + t + '/status')
            || enviados.size >= 8 || enviados.has(chave) || !await vigente()) throw new Error('Envio impedido.');
          intencao = undefined;
          enviados.add(chave);
          bloqueado = false;
        }
      }
      const r = await d.transporte(p);
      if ([401,403].includes(r.status)) bloqueado = true;
      return r;
    };
    const tokens = new ServicoDeToken({ armazem: d.armazem, transporte, limitador, env: d.env, relogio: d.agora });
    const http = criarClienteIfood({ app: { id: app.id, ambiente: 'TEST', clientId: app.clientId,
      nomeDoSegredo: app.nomeDoSegredo, homologacao: app.estadoHomologacao },
      tokens, transporte, limitador, env: d.env, relogio: d.agora, tempoMaximoMs: 5_000, maxTentativas: 1 });
    const r = await executarCicloCatalogo({ merchantId, catalogId: o.catalogoId, grupo: o.grupoId, alvos }, async pedido => {
      const resp = await http.chamar<unknown>(pedido);
      return { http: resp.status ?? 0, dados: resp.ok ? resp.dados : { error: true } };
    }, registrar, () => agora() - inicio < 90_000);
    return await finalizar(r.estado, r.motivo);
  } catch {
    return finalizar(passos > 1 ? 'INCERTO' : 'BLOQUEADO', 'interrupcao');
  }
}
