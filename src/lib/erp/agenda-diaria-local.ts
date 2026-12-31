/**
 * Ensaio durável por destinatário e recorte, sem transporte ou endereço.
 * O relógio e os eventos de provedor são explícitos. Nenhum timer é iniciado.
 * Cada arquivo publica um evento completo por link exclusivo no mesmo volume.
 */
import { randomUUID } from 'node:crypto';
import { link, lstat, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { CaixaDiariaSimulada, type DestinoDiario, type FonteDiaria } from './cardapio-diario';
import { pode } from './permissoes';

const configuracao = z.strictObject({ ativa: z.boolean(), horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) });
type Configuracao = z.infer<typeof configuracao>;
type Previa = ReturnType<CaixaDiariaSimulada['preparar']>;
type Retorno = Parameters<CaixaDiariaSimulada['registrar']>[2];
type Evento =
  | { tipo: 'CONFIGURAR'; configuracao: Configuracao }
  | { tipo: 'RELOGIO'; fonte: FonteDiaria; em: string; previa?: Previa }
  | { tipo: 'PROVEDOR'; chave: string; resultado: Retorno };

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const destinatario = z.object({
  parceiroId: id, pessoaId: id, papel: z.enum(['ADMIN', 'DONO', 'GERENTE']),
  ativo: z.literal(true), habilitado: z.literal(true), lojas: z.array(id).min(1),
});
const brasilia = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function exigir(ok: unknown): asserts ok {
  if (!ok) throw new Error('Confira o escopo, o horário e o histórico do ensaio diário.');
}

// Validar também o acesso à configuração antes de haver uma prévia na caixa.
// Nunca persistir o alcance. Toda releitura usa as permissões atuais.
function identificar(d: DestinoDiario) {
  const r = destinatario.parse(d);
  exigir(new Set(r.lojas).size === r.lojas.length);
  exigir(r.papel === 'ADMIN' ? d.alcance.nivel === 'FLOWFOODS' : d.alcance.nivel !== 'FLOWFOODS' && r.lojas.length === 1);
  exigir(pode(d.alcance, 'fichas.ver') && r.lojas.every(lojaId => pode(d.alcance, 'integracao.ver', { lojaId })));
  return { ...r, lojas: r.lojas.sort() };
}

function caixaLocal(d: DestinoDiario) {
  const caixa = new CaixaDiariaSimulada();
  const preparadas = new Map<string, Previa>();
  let config: Configuracao | null = null;
  function aplicar(e: Evento): Evento | null {
    if (e.tipo === 'CONFIGURAR') {
      const nova = configuracao.parse(e.configuracao);
      if (isDeepStrictEqual(config, nova)) return null;
      config = nova;
      return { ...e, configuracao: nova };
    }
    exigir(config);
    if (e.tipo === 'RELOGIO') {
      const em = z.iso.datetime({ offset: true }).parse(e.em);
      const [dia, horario] = brasilia.format(new Date(em)).split(' ');
      exigir(dia === e.fonte.dia && e.fonte.parceiroId === d.parceiroId);
      if (!config.ativa || horario < config.horario) return null;
      const previa = caixa.preparar(d, e.fonte, em);
      if (preparadas.has(previa.chave)) return null;
      preparadas.set(previa.chave, previa);
      return { ...e, previa };
    }
    exigir(e.tipo === 'PROVEDOR');
    const antes = caixa.historico(d, e.chave).length;
    // Parar a agenda impede novas tentativas, sem perder a confirmação
    // de uma mensagem que o provedor simulado já havia aceitado.
    exigir(config.ativa || ['ENTREGUE', 'DEVOLVIDO'].includes(e.resultado.estado));
    caixa.registrar(d, e.chave, e.resultado);
    return caixa.historico(d, e.chave).length === antes ? null : e;
  }
  return {
    aplicar,
    estado: (versao: number) => ({
      versao, configuracao: config, fuso: 'America/Sao_Paulo', remoto: false as const,
      previas: [...preparadas.values()].map(p => ({ ...p, historico: caixa.historico(d, p.chave) })),
    }),
  };
}

export function abrirAgendaDiariaLocal(pasta: string) {
  const raiz = resolve(pasta);
  function conferirPasta() {
    exigir(process.env.NODE_ENV === 'test' && dirname(raiz) === resolve(tmpdir()) &&
      /^ff-diaria-[a-zA-Z0-9]+$/.test(basename(raiz)));
  }
  conferirPasta();
  async function executar(d: DestinoDiario, pedido?: Evento) {
    conferirPasta();
    d = structuredClone(d);
    pedido = structuredClone(pedido);
    const destino = identificar(d);
    exigir((await lstat(raiz)).isDirectory());
    // Dois relógios ou retornos simultâneos disputam a mesma versão. O perdedor
    // reaplica a decisão sobre o histórico vencedor, inclusive a idempotência.
    for (let i = 0; i < 12; i++) {
      const caixa = caixaLocal(d);
      const nomes = (await readdir(raiz)).filter(n => n.endsWith('.json')).sort();
      const arquivo = (n: number) => String(n).padStart(9, '0') + '.json';
      for (const [versao, nome] of nomes.entries()) {
        const caminho = join(raiz, nome);
        exigir(nome === arquivo(versao) && (await lstat(caminho)).isFile());
        const salvo = JSON.parse(await readFile(caminho, 'utf8'));
        exigir(salvo.versao === versao && isDeepStrictEqual(salvo.destino, destino));
        const comprovado = caixa.aplicar(salvo.evento);
        exigir(comprovado && isDeepStrictEqual(comprovado, salvo.evento));
      }
      const versao = nomes.length;
      exigir(versao || pedido?.tipo === 'CONFIGURAR');
      const evento = pedido && caixa.aplicar(pedido);
      if (!evento) return caixa.estado(versao - 1);
      const tmp = join(raiz, randomUUID() + '.tmp');
      await writeFile(tmp, JSON.stringify({ versao, destino, evento }), { flag: 'wx', mode: 0o600, flush: true });
      try {
        await link(tmp, join(raiz, arquivo(versao)));
        return caixa.estado(versao);
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code !== 'EEXIST') throw erro;
      } finally {
        await unlink(tmp);
      }
    }
    throw new Error('A agenda mudou em simultâneo. Atualize a leitura.');
  }
  return {
    ler: (d: DestinoDiario) => executar(d),
    salvar: (d: DestinoDiario, c: Configuracao) => executar(d, { tipo: 'CONFIGURAR', configuracao: c }),
    agendar: (d: DestinoDiario, fonte: FonteDiaria, em: string) => executar(d, { tipo: 'RELOGIO', fonte, em }),
    registrar: (d: DestinoDiario, chave: string, resultado: Retorno) => executar(d, { tipo: 'PROVEDOR', chave, resultado }),
  };
}
