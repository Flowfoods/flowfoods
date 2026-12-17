import { z } from 'zod';
import { moduloLiberado } from './liberacao';
import { filtroDeLojas, pode, type Alcance } from './permissoes';
import { ErroDeRelatorio, type ClienteDoParceiro } from './tenant';
import { Prisma, type AmbienteDeIntegracao } from '@prisma/client';
import { compararObservacoesIfood, ESTADOS_OPERACIONAIS_IFOOD } from '@/lib/integracoes/ifood/pedido-venda-estados';
import { compararInstantes, lerInstante } from '@/lib/integracoes/ifood/instante-iso';
import { acoesCozinhaTest } from '@/lib/integracoes/ifood/cozinha-regras-test';

const complemento = z.object({
  nome: z.string(), quantidade: z.number(), grupo: z.string().nullable(),
  personalizacoes: z.array(z.object({ nome: z.string(), quantidade: z.number() })),
});
const complementos = z.array(complemento);
type Loja = { id: string; nome: string };
type Pedido = { id: string; numero: string; origem: string; canal: string | null; estado: string; estadoEm: Date;
  revisao: number; conflito: boolean; conferirAceite: boolean };
type Evento = { codigo: string; ocorridoEm: Date };
type Detalhe = Pedido & { modalidade: string; criadoEm: Date; eventos: Evento[]; haMaisEventos: boolean; itens: Array<{
  chave: string; nome: string; quantidade: string; unidade: string | null; complementos: z.infer<typeof complemento>[] | null;
}> };
type Pendente = { numero: string; origem: string; codigo: string; ocorridoEm: Date };

export const LIMITE_DA_FILA = 50;
const LIMITE_DE_EVENTOS = 50;
export type FilaDaCozinha =
  | { ok: false; motivo: 'bloqueada' | 'consulta'; mensagem: string }
  | { ok: true; ambiente: AmbienteDeIntegracao; lojas: Loja[]; loja: Loja | null; pedidos: Pedido[]; pendentes: Pendente[];
      maisPedidos: boolean; maisPendentes: boolean; detalhe: Detalhe | null };

const recusar = (mensagem: string): FilaDaCozinha => ({ ok: false, motivo: 'consulta', mensagem });
const idValido = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128 && v.trim() === v;
export const cabecalho = {
  id: true, numeroExibicao: true, pedidoExternoId: true, estado: true, estadoEm: true, revisao: true, canal: true,
  criadoNoIfoodEm: true, modalidade: true, orderTiming: true, deliveredBy: true,
  conexao: { select: { nomeExterno: true } },
  recebimento: { select: { evento: { select: { eventoId: true, codigoCompleto: true, criadoNoIfoodEm: true } } } },
} as const;
type PedidoLido = Prisma.PedidoVendaGetPayload<{ select: typeof cabecalho }>;
type Observacao = PedidoLido['recebimento']['evento'];
// Ordena o segundo em UTC e depois a fração original: o cast direto arredondaria a microssegundos.
const ordemDoEvento = Prisma.sql`regexp_replace(e."criadoNoIfoodEm", '[.][0-9]+', '')::timestamptz DESC,
  rtrim(coalesce(substring(e."criadoNoIfoodEm" from '[.]([0-9]+)'), ''), '0') COLLATE "C" DESC, e."eventoId" COLLATE "C" DESC`;

export async function comEstadoObservado(tx: ClienteDoParceiro, pedidos: PedidoLido[], lojaId: string, ambiente: AmbienteDeIntegracao): Promise<Pedido[]> {
  if (!pedidos.length) return [];
  const eventos = await tx.sql<Observacao & { pedido: string }>`SELECT DISTINCT ON (p.id, e."codigoCompleto")
    p.id AS pedido, e."eventoId", e."codigoCompleto", e."criadoNoIfoodEm"
    FROM "PedidoVenda" p JOIN "IntegracaoEventoIfood" e ON e."parceiroId" = p."parceiroId" AND e."lojaId" = p."lojaId"
      AND e.ambiente = p.ambiente AND e."merchantId" = p."merchantId" AND e."pedidoId" = p."pedidoExternoId"
    WHERE p."parceiroId" = ${tx.parceiroId} AND p."lojaId" = ${lojaId} AND p.ambiente::text = ${ambiente}
      AND p.id = ANY(${pedidos.map(p => p.id)}::text[]) AND (e.categoria IS NULL OR e.categoria = 'FOOD')
      AND e."codigoCompleto" = ANY(${[...ESTADOS_OPERACIONAIS_IFOOD]}::text[])
    ORDER BY p.id, e."codigoCompleto", ${ordemDoEvento}`;
  const agora = new Date();
  return pedidos.map(p => {
    const ancora = p.recebimento.evento;
    const observacoes = eventos.filter(e => e.pedido === p.id).sort((a, b) =>
      compararInstantes(lerInstante(a.criadoNoIfoodEm), lerInstante(b.criadoNoIfoodEm)));
    let atual = ancora, conflito = false;
    for (const evento of observacoes) {
      const ordem = compararObservacoesIfood(evento, atual);
      if (ordem === 'conflito') { conflito = true; atual = ancora; break; }
      if (ordem === 'posterior') atual = evento;
    }
    const conferirAceite = ambiente === 'TEST' && !conflito && atual.codigoCompleto === 'PLACED' &&
      acoesCozinhaTest({ ...p, estado: atual.codigoCompleto }, agora).includes('CONFIRMAR');
    return { id: p.id, numero: p.numeroExibicao ?? p.pedidoExternoId.slice(-8), origem: p.conexao.nomeExterno, conferirAceite,
      estado: atual.codigoCompleto, estadoEm: new Date(atual.criadoNoIfoodEm), revisao: p.revisao, canal: p.canal, conflito };
  });
}

/** Consulta local de uma única loja. O ambiente vem do parceiro autenticado. */
export async function lerFilaDaCozinha(
  cliente: ClienteDoParceiro, alcance: Alcance, contexto: { parceiroId: string; homologacaoDeIntegracao: boolean },
  filtros: { loja?: unknown; pedido?: unknown },
): Promise<FilaDaCozinha> {
  if (cliente.parceiroId !== contexto.parceiroId || typeof contexto.homologacaoDeIntegracao !== 'boolean' || !pode(alcance, 'kds.ver')) {
    return recusar('Seu acesso não inclui os pedidos desta cozinha.');
  }
  if ((filtros.loja !== undefined && (!idValido(filtros.loja) || !pode(alcance, 'kds.ver', { lojaId: filtros.loja }))) ||
      (filtros.pedido !== undefined && (!idValido(filtros.pedido) || !filtros.loja))) return recusar('Confira a loja e o pedido selecionados.');
  const ambiente = contexto.homologacaoDeIntegracao ? 'TEST' : 'PRODUCAO';
  try {
    return await cliente.transacao(async (tx): Promise<FilaDaCozinha> => {
      if (!await moduloLiberado(tx, 'pedidos-na-cozinha')) return { ok: false, motivo: 'bloqueada', mensagem: 'A fila da cozinha está bloqueada neste parceiro.' };
      const lojas = await tx.loja.findMany({ where: { id: filtroDeLojas(alcance), ativa: true }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
      const loja = filtros.loja === undefined ? lojas.length === 1 ? lojas[0] : null : lojas.find(l => l.id === filtros.loja);
      if (loja === undefined) return recusar('Esta loja está indisponível para o seu acesso.');
      const base = { ok: true, ambiente, lojas, loja } as const;
      if (!loja) return { ...base, pedidos: [], pendentes: [], maisPedidos: false, maisPendentes: false, detalhe: null };
      const origem = { lojaId: loja.id, ambiente } as const;
      if (typeof filtros.pedido === 'string') {
        const pedido = await tx.pedidoVenda.findFirst({ where: { ...origem, id: filtros.pedido }, select: {
          ...cabecalho, merchantId: true,
          itens: { orderBy: [{ indice: 'asc' }, { uniqueId: 'asc' }], select: {
            uniqueId: true, nome: true, quantidade: true, unidade: true, complementos: true,
          } },
        } });
        if (!pedido) return recusar('Este pedido está indisponível para a loja selecionada.');
        const eventos = await tx.sql<Evento>`SELECT "codigoCompleto" AS codigo, "criadoNoIfoodEm"::timestamptz AS "ocorridoEm"
          FROM "IntegracaoEventoIfood" e WHERE "parceiroId" = ${tx.parceiroId} AND "lojaId" = ${loja.id} AND ambiente::text = ${ambiente}
            AND "merchantId" = ${pedido.merchantId} AND "pedidoId" = ${pedido.pedidoExternoId}
            AND (e.categoria = 'FOOD' OR e.categoria IS NULL) AND e."codigoCompleto" = ANY(${[...ESTADOS_OPERACIONAIS_IFOOD]}::text[])
          ORDER BY ${ordemDoEvento} LIMIT ${LIMITE_DE_EVENTOS + 1}`;
        const [resumo] = await comEstadoObservado(tx, [pedido], loja.id, ambiente);
        const detalhe: Detalhe = { ...resumo, modalidade: pedido.modalidade, criadoEm: pedido.criadoNoIfoodEm,
          eventos: eventos.slice(0, LIMITE_DE_EVENTOS), haMaisEventos: eventos.length > LIMITE_DE_EVENTOS,
          itens: pedido.itens.map(i => ({ chave: i.uniqueId, nome: i.nome, quantidade: i.quantidade.toString(), unidade: i.unidade,
            complementos: complementos.safeParse(i.complementos).data ?? null })),
        };
        return { ...base, detalhe, pedidos: [], pendentes: [], maisPedidos: false, maisPendentes: false };
      }
      const pedidos = await tx.pedidoVenda.findMany({ where: origem, select: cabecalho, orderBy: [{ criadoNoIfoodEm: 'desc' }, { id: 'desc' }], take: LIMITE_DA_FILA + 1 });
      const pendentes = await tx.sql<Pendente>`SELECT right(p."pedidoId", 8) AS numero, p.origem, p.codigo, p."ocorridoEm" FROM (
        SELECT DISTINCT ON (e."merchantId", e."pedidoId") e."merchantId", e."pedidoId", c."nomeExterno" AS origem,
          e."codigoCompleto" AS codigo, e."criadoNoIfoodEm"::timestamptz AS "ocorridoEm"
        FROM "IntegracaoEventoIfood" e JOIN "IntegracaoConexao" c ON c."parceiroId" = e."parceiroId" AND c."lojaId" = e."lojaId" AND c.id = e."conexaoId"
        WHERE e."parceiroId" = ${tx.parceiroId} AND e."lojaId" = ${loja.id} AND e.ambiente::text = ${ambiente}
          AND (e.categoria = 'FOOD' OR e.categoria IS NULL) AND e."codigoCompleto" = ANY(${[...ESTADOS_OPERACIONAIS_IFOOD]}::text[])
          AND NOT EXISTS (SELECT 1 FROM "PedidoVenda" v WHERE v."parceiroId" = e."parceiroId" AND v."lojaId" = e."lojaId"
            AND v.ambiente = e.ambiente AND v."merchantId" = e."merchantId" AND v."pedidoExternoId" = e."pedidoId")
        ORDER BY e."merchantId", e."pedidoId", ${ordemDoEvento}
      ) p ORDER BY p."ocorridoEm" DESC, p."merchantId", p."pedidoId" LIMIT ${LIMITE_DA_FILA + 1}`;
      return { ...base, pedidos: await comEstadoObservado(tx, pedidos.slice(0, LIMITE_DA_FILA), loja.id, ambiente), pendentes: pendentes.slice(0, LIMITE_DA_FILA),
        maisPedidos: pedidos.length > LIMITE_DA_FILA, maisPendentes: pendentes.length > LIMITE_DA_FILA, detalhe: null };
    }, { repetivel: true, relatorio: {} });
  } catch (erro) {
    if (erro instanceof ErroDeRelatorio) return recusar('Não foi possível consultar a fila agora. Tente novamente.');
    throw erro;
  }
}
