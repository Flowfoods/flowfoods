/**
 * Saúde do cardápio (24/10/2026, referência: "Ficha técnica completa" da Nina)
 * — no topo da lista de fichas, só para quem vê preços. Responde "quantos pratos
 * já posso precificar, e o que falta nos outros?", com:
 *  - por canal, uma barra empilhada dentro / acima / sem dados (com as palavras:
 *    a cor nunca é o único sinal) e o atalho para a lista já filtrada;
 *  - o número principal (pratos prontos) e "o que falta", em passos numerados
 *    na ordem de resolver: custo → meta → preço.
 * As contas são as da lista (nenhuma fórmula nova); sem dados não vira zero.
 *
 * 11/12/2026 (decisão de Rodolfo, 548): o painel fica recolhido numa linha —
 * pratos prontos e o resumo por canal, nas mesmas contas das barras — para a
 * primeira ficha aparecer sem rolar; os detalhes abrem ao tocar e o aparelho
 * lembra a escolha de cada pessoa (`SaudeRecolhivel`).
 */

import Link from 'next/link';
import { CANAIS } from '@/lib/erp/canal-campos';
import { FILTROS_DE_FICHA_PADRAO, queryDosFiltrosDeFicha } from '@/lib/erp/ficha-campos';
import type { SaudeDoCanal, SaudeDoCardapio } from '@/lib/erp/saude-do-cardapio';
import { LINK_DE_TEXTO } from '../../ui/estilos';
import { Barra } from '../../ui/superficies';
import { SaudeRecolhivel } from './saude-recolhivel';

const fmt = (valor: number) => valor.toLocaleString('pt-BR');
const plural = (valor: number, um: string, varios: string) => `${fmt(valor)} ${valor === 1 ? um : varios}`;
/** "na Loja", "no Delivery", "no iFood". */
const noCanal = (c: SaudeDoCanal['canal']) => `${c === 'LOJA' ? 'na' : 'no'} ${CANAIS[c].curto}`;

function filtroDoCanal(base: string, s: SaudeDoCanal): string {
  return `${base}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, cmv: [{ canal: s.canal, status: 'semDados' }] })}`;
}

function BarraDoCanal({ s }: { s: SaudeDoCanal }) {
  const semDados = s.semCusto + s.semMeta + s.semPreco;
  const partes = [
    { n: s.dentro, cor: 'bg-ok', rotulo: 'dentro da meta' },
    { n: s.acima, cor: 'bg-atencao', rotulo: 'acima da meta' },
    { n: semDados, cor: 'bg-texto/15', rotulo: 'sem dados' },
  ].filter((p) => p.n > 0);
  return (
    <div
      role="img"
      aria-label={`${CANAIS[s.canal].rotulo}: ${partes.map((p) => `${fmt(p.n)} ${p.rotulo}`).join(', ') || 'nenhum prato oferecido'}`}
      className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-texto/5"
    >
      {partes.map((p) => (
        <span key={p.rotulo} className={`h-full first:rounded-l-full last:rounded-r-full ${p.cor}`} style={{ width: `${(p.n / Math.max(1, s.ofertados)) * 100}%` }} />
      ))}
    </div>
  );
}

/**
 * Resumo de um canal na linha fechada, com as MESMAS três contas da barra do canal: "Loja: 2 na meta, 1 acima, 10 sem
 * dados". Conta zerada não aparece (nunca "0 na meta" escondendo os sem dados); canal sem prato oferecido diz isso.
 */
export function resumoDoCanal(s: SaudeDoCanal): string {
  const semDados = s.semCusto + s.semMeta + s.semPreco;
  // Espaço sem quebra dentro de cada conta: no celular, "123" não fica numa linha e "acima" na seguinte.
  const contas = [
    s.dentro > 0 && `${fmt(s.dentro)}\u00a0na\u00a0meta`,
    s.acima > 0 && `${fmt(s.acima)}\u00a0acima`,
    semDados > 0 && `${fmt(semDados)}\u00a0sem\u00a0dados`,
  ].filter(Boolean);
  // Cada prato oferecido cai em exatamente uma das três contas (`saudeDoCardapio`).
  return `${CANAIS[s.canal].curto}: ${s.ofertados === 0 ? 'nenhum prato oferecido' : contas.join(', ')}`;
}

/** Identificador desta montagem da Saúde no servidor (sem relação com pessoa, loja ou dado). */
export function novaGeracao(): string {
  return crypto.randomUUID();
}

export function PainelDeSaude({
  saude,
  base,
  configuracaoHref,
  rota,
  abertaInicial = false,
  chavePessoa,
}: {
  saude: SaudeDoCardapio;
  base: string;
  configuracaoHref: string;
  /** Rota que guarda o aberto/fechado de quem está vendo (`POST`, a pessoa vem da sessão): `${base}/saude`. */
  rota: string;
  /** Como esta pessoa deixou a Saúde neste aparelho (`saudeAbertaPara`, cookie lido no servidor). */
  abertaInicial?: boolean;
  /** Quem está vendo, como chave opaca (`chaveDaPessoaNaSaude`): outra pessoa troca o componente na próxima montagem. */
  chavePessoa?: string;
}) {
  if (saude.pratos === 0) return null;
  // Cada montagem no servidor tem a sua: ao voltar pelo histórico, o navegador sabe que a página é a de antes.
  const geracao = novaGeracao();
  const semMeta = saude.canais.reduce((n, c) => n + c.semMeta, 0);
  const passos = [
    saude.custoIncompleto > 0 && {
      titulo: `Completar o custo de ${plural(saude.custoIncompleto, 'prato', 'pratos')}`,
      texto: 'Falta preço em algum insumo da receita. Sem custo completo não há CMV nem sugestão.',
      href: `${base}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, tipo: 'PRATO', incompleto: true })}`,
      acao: 'Ver os incompletos',
    },
    semMeta > 0 && {
      titulo: 'Definir a meta de CMV dos canais',
      texto: 'Sem meta não há comparação com a meta nem preço sugerido. As faixas do farol são independentes. A meta vale para todos os pratos do canal.',
      href: configuracaoHref,
      acao: 'Abrir a Precificação',
    },
    saude.pratosSemPreco > 0 && {
      titulo: `Definir o preço de ${plural(saude.pratosSemPreco, 'prato', 'pratos')}`,
      texto: 'Cada prato aparece uma vez, mesmo quando falta preço em mais de um canal com custo e meta definidos.',
      href: `${base}?${queryDosFiltrosDeFicha({ ...FILTROS_DE_FICHA_PADRAO, precoPendente: true })}`,
      acao: 'Ver os sem preço',
    },
  ].filter(Boolean) as { titulo: string; texto: string; href: string; acao: string }[];

  return (
    <SaudeRecolhivel
      key={chavePessoa}
      rota={rota}
      geracao={geracao}
      abertaInicial={abertaInicial}
      resumo={
        <>
          <span className="font-semibold tabular-nums text-texto">{`${fmt(saude.prontos)} de ${fmt(saude.pratos)}`}</span>
          {` ${saude.pratos === 1 ? 'prato pronto' : 'pratos prontos'}`}
          {saude.canais.map((s) => (
            <span key={s.canal} className="tabular-nums">{` · ${resumoDoCanal(s)}`}</span>
          ))}
        </>
      }
    >
      <p className="mb-4 text-[12px] leading-snug text-suave">
        {plural(saude.pratos, 'prato ativo', 'pratos ativos')} · comparação do CMV com a meta, canal a canal
      </p>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <ul className="space-y-4">
          {saude.canais.map((s) => {
            const semDados = s.semCusto + s.semMeta + s.semPreco;
            return (
              <li key={s.canal}>
                <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                  <span className="font-semibold text-texto">{CANAIS[s.canal].rotulo}</span>
                  <span className="text-suave tabular-nums">
                    {s.ofertados === 0
                      ? 'nenhum prato oferecido'
                      : [s.dentro && `${fmt(s.dentro)} dentro da meta`, s.acima && `${fmt(s.acima)} acima`, semDados && `${fmt(semDados)} sem dados`].filter(Boolean).join(' · ')}
                  </span>
                </div>
                {s.ofertados > 0 && <BarraDoCanal s={s} />}
                {semDados > 0 && (
                  <Link href={filtroDoCanal(base, s)} className={`${LINK_DE_TEXTO} mt-1 inline-flex min-h-11 items-center text-[12px] sm:min-h-0`}>
                    Ver os sem dados {noCanal(s.canal)}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>

        <div className="rounded-[10px] border border-linha bg-fundo/60 px-4 py-4">
          <p className="text-[12px] font-medium text-suave">Pratos prontos para decidir o preço</p>
          <p className="mt-1 text-[34px] font-semibold leading-none text-texto">
            {fmt(saude.prontos)}
            <span className="ml-1 text-[16px] font-medium text-suave">de {fmt(saude.pratos)}</span>
          </p>
          <div className="mt-3">
            <Barra valor={saude.prontos} total={saude.pratos} tom={saude.prontos === saude.pratos ? 'ok' : 'alerta'} rotulo={`${fmt(saude.prontos)} de ${fmt(saude.pratos)} pratos com CMV calculado em todos os canais que oferecem`} />
          </div>
          {passos.length === 0 ? (
            <p className="mt-3 text-[13px] text-suave">{saude.prontos === saude.pratos
              ? 'Tudo pronto: cada prato tem CMV calculado nos canais em que vende.'
              : 'Confira os canais ofertados e o custo físico dos pratos pendentes.'}</p>
          ) : (
            <ol className="mt-4 space-y-3">
              {passos.map((p, n) => (
                <li key={p.titulo} className="flex gap-3">
                  <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-linha-forte text-[12px] font-semibold text-texto">
                    {n + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-texto">{p.titulo}</p>
                    <p className="text-[12px] leading-relaxed text-suave">{p.texto}</p>
                    <Link href={p.href} className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center text-[12px] sm:min-h-0`}>
                      {p.acao}
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </SaudeRecolhivel>
  );
}
