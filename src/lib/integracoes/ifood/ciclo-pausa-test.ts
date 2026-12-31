import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ContextoCiclo, DesfechoCiclo } from './ciclo-merchant-tipos';
import { pausaUtcDaProposta } from './diagnostico-pausas-test';
import { resumirPausasMerchantTest } from './merchant-pausas-test';
import { instante, origemMerchantTest } from './merchant-recibo-test';

const cincoMinutos = 300_000;
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const marcador = 'FlowFoods TEST ';
const proposta = z.strictObject({
  description: z.string().startsWith(marcador).refine(s => z.uuidv4().safeParse(s.slice(marcador.length)).success),
  start: z.iso.datetime({ precision: 0 }), end: z.iso.datetime({ precision: 0 }),
}).refine(p => Date.parse(p.end) - Date.parse(p.start) === cincoMinutos);
const backup = z.strictObject({ tipo: z.literal('PAUSA'), proposta, idPausa: id.optional() });
const registro = z.object({ id, description: z.string(), start: instante, end: instante });
type Backup = z.infer<typeof backup>;
type Pausa = z.infer<typeof registro>;
type Resposta = Awaited<ReturnType<ContextoCiclo['chamar']>>;
class Divergencia extends Error {}

const concluir = (): DesfechoCiclo => ({ situacao: 'CONFERIDO', motivo: null });
const falhar = (motivo = 'pausa-inconclusiva'): DesfechoCiclo => ({ situacao: 'FALHOU', motivo });
const pendente = (erro?: unknown): DesfechoCiclo =>
  ({ situacao: 'RECUPERAR', motivo: erro instanceof Divergencia ? 'pausa-divergente' : 'pausa-pendente' });

function iso(ms: number) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

async function status(c: ContextoCiclo) {
  // O adaptador também confere o canal e registra as validações, inclusive quando indisponível.
  const r = await c.chamar('GET', '/status');
  if (!r.ok || r.http !== 200) throw new Error();
}

function validarLista(c: ContextoCiclo, dados: unknown) {
  try {
    resumirPausasMerchantTest(c.origem.merchantId, dados);
    return z.array(registro).parse(dados);
  } catch { throw new Divergencia(); }
}

async function listar(c: ContextoCiclo, criacaoConfirmada?: Backup & { idPausa: string }) {
  const r = await c.chamar('GET', '/interruptions');
  if (!r.ok || r.http !== 200) throw new Error();
  // Só no próprio ensaio após salvar o ID do 201. Na retomada, o ID no
  // backup também pode ter vindo de um GET, sem confirmação do POST.
  const utc = criacaoConfirmada && pausaUtcDaProposta(c.origem, r.dados, criacaoConfirmada);
  return validarLista(c, utc ?? r.dados);
}

function identificar(b: Backup, lista: Pausa[]) {
  const [p] = lista;
  if (lista.length !== 1 || (b.idPausa && b.idPausa !== p.id) || p.description !== b.proposta.description ||
      Date.parse(p.start) !== Date.parse(b.proposta.start) || Date.parse(p.end) !== Date.parse(b.proposta.end)) {
    throw new Divergencia();
  }
  return p.id;
}

function idCriado(c: ContextoCiclo, b: Backup, dados: unknown) {
  const minimo = z.strictObject({ id }).safeParse(dados);
  if (minimo.success) return minimo.data.id;
  const eco = pausaUtcDaProposta(c.origem, [dados], b);
  return identificar(b, validarLista(c, eco ?? [dados]));
}

/** Só chega aqui com um GET novo. Nem a confirmação do POST nem um backup antigo autorizam DELETE sozinhos. */
async function remover(c: ContextoCiclo, b: Backup, lista: Pausa[], falha: string | null) {
  const idPausa = identificar(b, lista);
  const agora = Date.now();
  if (agora < Date.parse(b.proposta.start) || agora >= Date.parse(b.proposta.end)) return pendente();
  if (!b.idPausa) await c.salvar({ ...b, idPausa });
  if (Date.now() < agora || Date.now() >= Date.parse(b.proposta.end)) return pendente();
  const r = await c.chamar('DELETE', '/interruptions/' + idPausa).catch(() => null);
  if ((await listar(c)).length) return pendente();
  const statusFinal = await status(c).then(() => true, () => false);
  if (!r?.ok || r.http !== 204 || r.dados != null || !statusFinal) return falhar();
  return falha ? falhar(falha) : concluir();
}

async function recuperar(c: ContextoCiclo, b: Backup) {
  const inicioLeitura = Date.now();
  if (inicioLeitura < Date.parse(b.proposta.start)) throw new Divergencia();
  const lista = await listar(c);
  const fim = Date.parse(b.proposta.end);
  if (Date.now() < inicioLeitura) return pendente();
  if (lista.length) return remover(c, b, lista, null);
  // A leitura vazia precisa ter começado depois do prazo, mesmo em caso de latência.
  if (inicioLeitura < fim) return pendente();
  return status(c).then(concluir, () => falhar());
}

function semEfeito(r: Resposta | null) {
  return r?.http != null && [400, 401, 403, 404, 409, 422, 429].includes(r.http);
}

async function ensaiar(c: ContextoCiclo, b: Backup) {
  const p = b.proposta;
  const criacao = await c.chamar('POST', '/interruptions', p).catch(() => null);
  if (criacao?.http === 201 && !criacao.ok) throw new Divergencia();
  if (!criacao?.ok || criacao.http !== 201) {
    const lista = await listar(c);
    if (!lista.length) return semEfeito(criacao) ? falhar() : pendente();
    // Se o POST perdeu a resposta, só o nosso marcador único com o intervalo exato pode identificar a pausa.
    return remover(c, b, lista, 'pausa-inconclusiva');
  }
  const salva = { ...b, idPausa: idCriado(c, b, criacao.dados) };
  await c.salvar(salva);
  const durante = await listar(c, salva);
  if (!durante.length) return pendente();
  identificar(salva, durante);
  // Mesmo sem status durante a pausa, priorizar a remoção com nova conferência de identidade.
  let falha = await status(c).then(() => null, () => 'pausa-inconclusiva');
  if (c.conflito && !falha) {
    const antes = await listar(c, salva);
    identificar(salva, antes);
    const fim = Date.parse(p.end) - 60_000;
    if (fim <= Date.now()) return remover(c, salva, antes, 'conflito-pausa-inconclusivo');
    // A tentativa negativa não estende a janela da pausa. Se aceita, tem marcador distinto.
    const conflito = { description: p.description + ' conflito', start: p.start, end: iso(fim) };
    const r = await c.chamar('POST', '/interruptions', conflito, true).catch(() => null);
    if (!semEfeito(r)) {
      await listar(c);
      return pendente();
    }
    if (r?.http !== 409 || !r.sobreposicao || r.ok) falha = 'conflito-pausa-inconclusivo';
  }
  return remover(c, salva, await listar(c, salva), falha);
}

/** M2. O ciclo de recuperação nunca cria uma pausa nem reproduz a tentativa de conflito. */
export async function executarCicloPausa(c: ContextoCiclo): Promise<DesfechoCiclo> {
  let podeTerEfeito = c.backup !== null;
  try {
    origemMerchantTest.parse(c.origem);
    if (c.dia !== null || typeof c.conflito !== 'boolean' || (c.backup !== null && c.conflito)) throw new Divergencia();
    if (c.backup !== null) {
      const salvo = backup.safeParse(c.backup);
      if (!salvo.success) throw new Divergencia();
      return await recuperar(c, salvo.data);
    }
    if ((await listar(c)).length) return falhar('pausas-existentes');
    await status(c);
    const inicio = Date.now();
    const b = backup.parse({ tipo: 'PAUSA', proposta: {
      description: marcador + randomUUID(), start: iso(inicio), end: iso(inicio + cincoMinutos),
    } });
    await c.salvar(b);
    if (Date.now() >= Date.parse(b.proposta.end)) return falhar();
    podeTerEfeito = true;
    return await ensaiar(c, b);
  } catch (erro) {
    return podeTerEfeito ? pendente(erro) : falhar();
  }
}
