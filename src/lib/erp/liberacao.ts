/**
 * Liberação de módulos por parceiro (decisão de Rodolfo de 25/10/2026: "cada módulo liberado individualmente por Rodolfo para
 * cada Parceiro Flow"; INT-1.1, decisão 482).
 *
 * Esta é a BASE da camada, não a rodada inteira (catálogo com cadeado, pedido do parceiro e central de solicitações continuam na
 * rodada da liberação). Os módulos de `MODULOS_COM_LIBERACAO` dependem dela e nascem bloqueados. Os
 * módulos que já existem seguem como estão: o estado inicial deles não foi decidido, e esta base não tira nem dá acesso a eles.
 *
 * Regras:
 *  - acesso efetivo = módulo liberado para o parceiro E a permissão da pessoa e da loja (a liberação não substitui a 0.4);
 *  - bloquear não apaga dado nem histórico; liberar de novo não restaura nada além do acesso;
 *  - quem grava é o nível 1 (o teste-guarda reprova chamar `mudarLiberacao` de rota do parceiro);
 *  - repetir a mesma mudança não cria registro nem histórico.
 */

import type { ClienteDoParceiro } from './tenant';
import type { AmbienteDeIntegracao } from '@prisma/client';
import { alcancaLoja, type Alcance } from './permissoes';
import { rotularOrigensDaConsultoria } from './consultoria-rotulos';

export const MODULOS_COM_LIBERACAO = ['integracao', 'consultoria-de-delivery', 'pedidos-na-cozinha'] as const;
export type ModuloComLiberacao = (typeof MODULOS_COM_LIBERACAO)[number];

export const ROTULO_DO_MODULO: Record<ModuloComLiberacao, string> = {
  integracao: 'Integração',
  'consultoria-de-delivery': 'Consultoria de Delivery',
  'pedidos-na-cozinha': 'Pedidos na Cozinha (KDS)',
};

export function ehModuloComLiberacao(x: unknown): x is ModuloComLiberacao {
  return typeof x === 'string' && (MODULOS_COM_LIBERACAO as readonly string[]).includes(x);
}

/** O módulo está liberado para este parceiro? Sem registro, um módulo com liberação nasce bloqueado. */
export async function moduloLiberado(cliente: ClienteDoParceiro, modulo: ModuloComLiberacao): Promise<boolean> {
  const r = await cliente.liberacaoDeModulo.findUnique({
    where: { parceiroId_modulo: { parceiroId: cliente.parceiroId, modulo } },
    select: { liberado: true },
  });
  return r?.liberado ?? false;
}

interface FonteAdicionalGravada { conexaoId: string; lojaId: string }

interface LiberacaoGravada {
  id: string;
  liberado: boolean;
  consultoriaLojaId: string | null;
  consultoriaConexaoId: string | null;
  consultoriaRevisao: number;
  conexoesAdicionais: string[];
  /** Mesmas adicionais, com a loja de cada conexão (a principal ou outra loja do parceiro). */
  fontesAdicionais: FonteAdicionalGravada[];
}

/** Lojas do recorte com as conexões de cada uma: a loja da principal primeiro, com a principal à frente. */
export interface LojaDoRecorte { lojaId: string; conexoes: string[] }

async function lerLiberacao(cliente: ClienteDoParceiro, modulo: ModuloComLiberacao): Promise<LiberacaoGravada | undefined> {
  // Uma única leitura mantém a seleção e sua versão no mesmo snapshot.
  const [linha] = await cliente.sql<Omit<LiberacaoGravada, 'conexoesAdicionais'>>`
    SELECT l.id, l.liberado, l."consultoriaLojaId", l."consultoriaConexaoId", l."consultoriaRevisao",
      COALESCE((SELECT json_agg(json_build_object('conexaoId', f."conexaoId", 'lojaId', f."lojaId") ORDER BY f."conexaoId")
        FROM "ConsultoriaFonteAdicional" f
        WHERE f."parceiroId"=l."parceiroId" AND f."principalLojaId"=l."consultoriaLojaId" AND f."principalId"=l."consultoriaConexaoId"),
        '[]'::json) AS "fontesAdicionais"
    FROM "LiberacaoDeModulo" l WHERE l."parceiroId"=${cliente.parceiroId} AND l.modulo=${modulo}`;
  if (!linha) return undefined;
  const fontesAdicionais = [...linha.fontesAdicionais].sort((x, y) => x.conexaoId < y.conexaoId ? -1 : x.conexaoId > y.conexaoId ? 1 : 0);
  return { ...linha, fontesAdicionais, conexoesAdicionais: fontesAdicionais.map(f => f.conexaoId) };
}

function lojasDoRecorte(linha?: LiberacaoGravada): LojaDoRecorte[] {
  if (!linha?.consultoriaLojaId || !linha.consultoriaConexaoId) return [];
  const lojas = new Map<string, string[]>([[linha.consultoriaLojaId, [linha.consultoriaConexaoId]]]);
  for (const fonte of linha.fontesAdicionais) lojas.set(fonte.lojaId, [...lojas.get(fonte.lojaId) ?? [], fonte.conexaoId]);
  return [...lojas].map(([lojaId, conexoes]) => ({ lojaId, conexoes }));
}

async function apresentarRecorte(parceiroId: string, linha?: LiberacaoGravada) {
  const recorte = {
    liberado: linha?.liberado ?? false, consultoriaLojaId: linha?.consultoriaLojaId ?? null,
    consultoriaConexaoId: linha?.consultoriaConexaoId ?? null, conexoesAdicionais: linha?.conexoesAdicionais ?? [],
    lojas: lojasDoRecorte(linha),
  };
  const dados = new TextEncoder().encode(JSON.stringify([parceiroId, linha?.consultoriaRevisao ?? 0, recorte]));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', dados));
  const versaoRecorte = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  return { ...recorte, versaoRecorte };
}

export async function recorteDaConsultoria(cliente: ClienteDoParceiro) {
  return apresentarRecorte(cliente.parceiroId, await lerLiberacao(cliente, 'consultoria-de-delivery'));
}

function origemDaConsultoria(ambiente: AmbienteDeIntegracao) {
  return { provedor: 'IFOOD', ambiente, estado: 'ATIVA', loja: { ativa: true }, modulos: { some: { modulo: 'ANALYTICS', estado: 'ATIVO' } } } as const;
}

export async function opcoesDeRecorteDaConsultoria(cliente: ClienteDoParceiro, ambiente: AmbienteDeIntegracao) {
  const origens = await cliente.integracaoConexao.findMany({
    where: origemDaConsultoria(ambiente),
    select: { id: true, lojaId: true, nomeExterno: true, loja: { select: { nome: true } }, marca: { select: { nome: true } } },
    orderBy: [{ loja: { nome: 'asc' } }, { nomeExterno: 'asc' }, { id: 'asc' }],
  });
  return rotularOrigensDaConsultoria(origens.map(origem => ({
    id: origem.id,
    lojaId: origem.lojaId,
    rotulo: origem.marca && origem.marca.nome !== origem.nomeExterno
      ? `${origem.loja.nome} · ${origem.marca.nome} (${origem.nomeExterno})`
      : `${origem.loja.nome} · ${origem.nomeExterno}`,
  })));
}

/** Os módulos liberados para o parceiro (para o menu e o hub decidirem as abas que dependem de liberação). */
export async function modulosLiberados(cliente: ClienteDoParceiro, alcance?: Pick<Alcance, 'lojas'>): Promise<Set<ModuloComLiberacao>> {
  const linhas = await cliente.liberacaoDeModulo.findMany({
    where: { liberado: true },
    select: { modulo: true, consultoriaLojaId: true, fontesAdicionais: { select: { lojaId: true } } },
  });
  // A Consultoria aparece para quem alcança ao menos uma loja do recorte; a leitura confere cada loja de novo.
  return new Set(linhas
    .filter(l => l.modulo !== 'consultoria-de-delivery' || (l.consultoriaLojaId && (!alcance ||
      [l.consultoriaLojaId, ...l.fontesAdicionais.map(f => f.lojaId)].some(lojaId => alcancaLoja(alcance, lojaId)))))
    .map(l => l.modulo).filter(ehModuloComLiberacao));
}

/** B0.1 · os módulos com liberação que NÃO estão no conjunto (o que o menu do nível 1 marca como "Não liberado"). */
export function modulosNaoLiberados(liberados: ReadonlySet<ModuloComLiberacao>): ModuloComLiberacao[] {
  return MODULOS_COM_LIBERACAO.filter((m) => !liberados.has(m));
}

/** Nenhum módulo liberado: parceiro que não tem nenhum (o padrão de quem nasce). */
export const NENHUM_MODULO_LIBERADO: ReadonlySet<ModuloComLiberacao> = new Set();

/** Todos os módulos com liberação: o nível 1 vê as abas deles em qualquer parceiro (é quem libera). */
export const TODOS_OS_MODULOS_COM_LIBERACAO: ReadonlySet<ModuloComLiberacao> = new Set(MODULOS_COM_LIBERACAO);

export interface EstadoDaLiberacao {
  modulo: ModuloComLiberacao;
  rotulo: string;
  liberado: boolean;
  mudadoEm: Date | null;
  mudadoPorNome: string | null;
}

/** Todos os módulos com liberação, com o estado de agora neste parceiro (para a tela do nível 1). */
export async function liberacoesDoParceiro(cliente: ClienteDoParceiro): Promise<EstadoDaLiberacao[]> {
  const linhas = await cliente.liberacaoDeModulo.findMany({ select: { modulo: true, liberado: true, mudadoEm: true, mudadoPorNome: true } });
  return MODULOS_COM_LIBERACAO.map((modulo) => {
    const l = linhas.find((x) => x.modulo === modulo);
    return { modulo, rotulo: ROTULO_DO_MODULO[modulo], liberado: l?.liberado ?? false, mudadoEm: l?.mudadoEm ?? null, mudadoPorNome: l?.mudadoPorNome ?? null };
  });
}

export type ResultadoDaLiberacao = { ok: true; mudou: boolean; liberado: boolean } | { ok: false; erro: string };

interface EscolhaDaConsultoria {
  conexaoId?: string;
  ambiente?: AmbienteDeIntegracao;
  conexoesAdicionais?: string[];
  versaoEsperada?: string;
}

function idDeConexaoValido(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 128;
}

interface RecorteEscolhido { lojaId: string; conexaoId: string; conexoesAdicionais: string[]; fontesAdicionais: FonteAdicionalGravada[] }

async function validarOrigens(
  tx: ClienteDoParceiro, conexaoId: string, ambiente: AmbienteDeIntegracao, adicionais: string[],
): Promise<{ recorte: RecorteEscolhido } | { erro: string }> {
  const integracao = await tx.sql`SELECT id FROM "LiberacaoDeModulo"
    WHERE "parceiroId"=${tx.parceiroId} AND modulo='integracao' AND liberado FOR SHARE`;
  if (!integracao.length) return { erro: 'Libere Integração para este parceiro antes de configurar a origem da Consultoria.' };

  // Uma desativação concorrente da loja, da conexão ou de Analytics aguarda a decisão já em curso.
  const ids = [conexaoId, ...adicionais];
  const linhas = await tx.sql<{ id: string; lojaId: string; merchant: string }>`
    SELECT c.id, c."lojaId", c."idExterno" AS merchant FROM "IntegracaoConexao" c
    JOIN "Loja" l ON l."parceiroId"=c."parceiroId" AND l.id=c."lojaId" AND l.ativa
    JOIN "IntegracaoConexaoModulo" m ON m."parceiroId"=c."parceiroId" AND m."conexaoId"=c.id
    WHERE c."parceiroId"=${tx.parceiroId} AND c.id=ANY(${ids}::text[]) AND c.provedor='IFOOD'
      AND c.ambiente=${ambiente}::"AmbienteDeIntegracao" AND c.estado='ATIVA' AND m.modulo='ANALYTICS' AND m.estado='ATIVO'
    ORDER BY c.id, m.id FOR SHARE OF c,l,m`;
  const origens = new Map(linhas.map(origem => [origem.id, origem]));
  const principal = origens.get(conexaoId);
  if (!principal || origens.size !== ids.length) return { erro: 'Toda origem escolhida precisa ter Analytics ativo neste parceiro e ambiente.' };
  // Marcas de outras lojas ativas do mesmo parceiro e ambiente entram no recorte; cada loja do iFood só uma vez.
  if (new Set([...origens.values()].map(origem => origem.merchant)).size !== ids.length) {
    return { erro: 'Cada loja do iFood só pode aparecer uma vez no recorte.' };
  }
  return { recorte: {
    lojaId: principal.lojaId, conexaoId, conexoesAdicionais: adicionais,
    fontesAdicionais: adicionais.map(id => ({ conexaoId: id, lojaId: origens.get(id)!.lojaId })),
  } };
}

/**
 * Liberar ou bloquear um módulo para o parceiro (nível 1). Mesma mudança repetida não grava nada. Grava o histórico do
 * parceiro na mesma transação: ou fica a mudança com o registro, ou nada.
 */
export async function mudarLiberacao(
  cliente: ClienteDoParceiro, modulo: unknown, liberado: boolean, autorNome: string,
  recorteConsultoria?: EscolhaDaConsultoria,
): Promise<ResultadoDaLiberacao> {
  if (!ehModuloComLiberacao(modulo)) return { ok: false, erro: 'Módulo desconhecido.' };
  if (typeof liberado !== 'boolean') return { ok: false, erro: 'Diga se é para liberar ou bloquear.' };
  const habilitarConsultoria = modulo === 'consultoria-de-delivery' && liberado;
  const { conexaoId, ambiente, conexoesAdicionais, versaoEsperada } = recorteConsultoria ?? {};
  if (habilitarConsultoria && (!idDeConexaoValido(conexaoId) || (ambiente !== 'PRODUCAO' && ambiente !== 'TEST'))) {
    return { ok: false, erro: 'Escolha a loja e a origem Analytics da prévia.' };
  }
  if (conexoesAdicionais !== undefined && (!Array.isArray(conexoesAdicionais) || !conexoesAdicionais.every(idDeConexaoValido)
      || new Set([conexaoId, ...conexoesAdicionais]).size !== conexoesAdicionais.length + 1)) {
    return { ok: false, erro: 'Escolha cada marca uma única vez, separando a principal das adicionais.' };
  }
  const erroDeVersao = { ok: false, erro: 'A liberação mudou ou o formulário expirou. Atualize para conferir as marcas e tente de novo.' } as const;
  if (conexoesAdicionais !== undefined && versaoEsperada === undefined) return erroDeVersao;
  if (versaoEsperada !== undefined && (typeof versaoEsperada !== 'string' || !/^[a-f0-9]{64}$/.test(versaoEsperada))) return erroDeVersao;
  const autor = String(autorNome ?? '').trim().slice(0, 120);
  if (!autor) return { ok: false, erro: 'Falta quem fez a mudança.' };
  return cliente.transacao(async (tx): Promise<ResultadoDaLiberacao> => {
    // Uma mudança por parceiro e módulo de cada vez: dois cliques ao mesmo tempo não gravam dois históricos.
    await tx.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`erp-liberacao:${tx.parceiroId}:${modulo}`}, 0))::text AS "trava"`;
    const atual = await lerLiberacao(tx, modulo);
    const anteriores = atual?.conexoesAdicionais ?? [];
    let recorte: RecorteEscolhido | undefined;
    if (habilitarConsultoria && conexaoId && ambiente) {
      // O formulário antigo desconhece as adicionais. Não pode trocá-las de principal nem reativá-las por acidente.
      if (conexoesAdicionais === undefined && anteriores.length && (conexaoId !== atual?.consultoriaConexaoId || !atual.liberado)) return erroDeVersao;
      const escolha = await validarOrigens(tx, conexaoId, ambiente, conexoesAdicionais ? [...conexoesAdicionais].sort() : anteriores);
      if ('erro' in escolha) return { ok: false, erro: escolha.erro };
      recorte = escolha.recorte;
    }
    const mudouRecorte = !!recorte && (atual?.consultoriaConexaoId !== recorte.conexaoId ||
      recorte.conexoesAdicionais.length !== anteriores.length || recorte.conexoesAdicionais.some((id, i) => id !== anteriores[i]));
    if (atual?.liberado === liberado && !mudouRecorte) return { ok: true, mudou: false, liberado };
    if (!atual && !liberado) return { ok: true, mudou: false, liberado: false };
    if (versaoEsperada !== undefined && (await apresentarRecorte(tx.parceiroId, atual)).versaoRecorte !== versaoEsperada) return erroDeVersao;
    if (mudouRecorte && anteriores.length && atual?.consultoriaConexaoId) {
      await tx.consultoriaFonteAdicional.deleteMany({ where: { principalId: atual.consultoriaConexaoId } });
    }
    const dados = {
      liberado, mudadoEm: new Date(), mudadoPorNome: autor,
      ...(modulo === 'consultoria-de-delivery' ? { consultoriaRevisao: (atual?.consultoriaRevisao ?? 0) + 1 } : {}),
      ...(recorte ? { consultoriaLojaId: recorte.lojaId, consultoriaConexaoId: recorte.conexaoId } : {}),
    };
    const linha = atual
      ? await tx.liberacaoDeModulo.update({ where: { id: atual.id }, data: dados, select: { id: true } })
      : await tx.liberacaoDeModulo.create({ data: { parceiroId: tx.parceiroId, modulo, ...dados }, select: { id: true } });
    if (mudouRecorte && recorte?.conexoesAdicionais.length) {
      await tx.consultoriaFonteAdicional.createMany({ data: recorte.fontesAdicionais.map(fonte => ({
        parceiroId: tx.parceiroId, lojaId: fonte.lojaId, principalLojaId: recorte.lojaId, principalId: recorte.conexaoId, conexaoId: fonte.conexaoId,
      })) });
    }
    // O histórico só cita outras lojas quando o recorte tem alguma, para o registro de uma loja continuar igual.
    const outrasLojas = (lojaId: string | null, fontes: FonteAdicionalGravada[]) => {
      const lojas = [...new Set(fontes.filter(f => f.lojaId !== lojaId).map(f => f.lojaId))].sort();
      return lojas.length ? { outrasLojas: lojas } : {};
    };
    const recorteAnterior = atual?.consultoriaConexaoId
      ? { lojaId: atual.consultoriaLojaId, conexaoId: atual.consultoriaConexaoId, conexoesAdicionais: anteriores,
          ...outrasLojas(atual.consultoriaLojaId, atual.fontesAdicionais) } : {};
    const recorteNovo = recorte
      ? { lojaId: recorte.lojaId, conexaoId: recorte.conexaoId, conexoesAdicionais: recorte.conexoesAdicionais,
          ...outrasLojas(recorte.lojaId, recorte.fontesAdicionais) }
      : recorteAnterior;
    await tx.historicoAlteracao.create({
      data: {
        parceiroId: tx.parceiroId,
        entidade: 'LiberacaoDeModulo',
        entidadeId: linha.id,
        acao: liberado ? atual?.liberado ? 'ALTEROU' : 'LIBEROU' : 'BLOQUEOU',
        antes: { modulo: ROTULO_DO_MODULO[modulo], situacao: atual?.liberado ? 'Liberado' : 'Bloqueado', ...recorteAnterior },
        depois: { modulo: ROTULO_DO_MODULO[modulo], situacao: liberado ? 'Liberado' : 'Bloqueado', ...recorteNovo },
        autorNome: autor,
      },
    });
    return { ok: true, mudou: true, liberado };
  });
}
