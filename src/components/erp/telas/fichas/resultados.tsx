import Link from 'next/link';
import { FAIXAS_DO_CMV } from '@/lib/erp/cmv-faixas-campos';
import { porcentagemDoCmv } from '@/lib/erp/cmv-produto-campos';
import { queryDosFiltrosDeFicha, type FiltrosDeFicha } from '@/lib/erp/ficha-campos';
import { CLASSES_ABC, type ResultadoFicha, type ResultadoVendas } from '@/lib/erp/ficha-vendas';
import type { SaudeDoCardapio } from '@/lib/erp/saude-do-cardapio';
import { formatarDinheiro, formatarPontosBase } from '@/lib/erp/unidades';
import { Barra, Metrica } from '../../ui/superficies';
import { AmostraDaFaixa, APRESENTACAO_DA_FAIXA } from './farol';

const inteiro = (n: number) => n.toLocaleString('pt-BR');
const percentual = (n: number, total: number) => porcentagemDoCmv({ num: 10000n * BigInt(n), den: BigInt(total) });
const cores = { A: 'bg-ok', B: 'bg-atencao', C: 'bg-suave' };
const semValor = (motivo: string) => <span className="text-suave">
  <span aria-hidden="true">—</span>
  <span className="sr-only">{motivo}</span>
</span>;
const pendente = semValor('Aguardando dados');
const semClasse = semValor('Sem classificação');

function Curva({ vendas }: { vendas: ResultadoVendas | null }) {
  if (!vendas) return <p>O filtro A/B/C depende da cobertura de vendas por item.</p>;
  if (!vendas.receitaCentavos) return <p>Sem faturamento para classificar no período.</p>;
  return <>
    <div className="flex h-2 overflow-hidden rounded-full" aria-hidden>
      {CLASSES_ABC.map(c => <span key={c} className={cores[c]} style={{ width: 100 * vendas.abc[c].receitaCentavos / vendas.receitaCentavos + '%' }} />)}
    </div>
    <ul className="flex flex-wrap justify-between gap-1">
      {CLASSES_ABC.map(c => <li key={c}><b>{c} · {inteiro(vendas.abc[c].fichas)}</b><br />{percentual(vendas.abc[c].receitaCentavos, vendas.receitaCentavos)}</li>)}
    </ul>
    <p>Cortes em {formatarPontosBase(vendas.limites.aBp)} e {formatarPontosBase(vendas.limites.bBp)}.</p>
  </>;
}

export function ResultadosDasFichas({ saude, base, filtros, vendas = null }: {
  saude: SaudeDoCardapio | null;
  base: string;
  filtros: FiltrosDeFicha;
  /** Ausente na operação até a conciliação da C10. */
  vendas?: ResultadoVendas | null;
}) {
  if (!saude) return null;
  const { pratos, prontos, ifood } = saude;
  const calculadas = ifood && FAIXAS_DO_CMV.reduce((s, faixa) => s + ifood.farois[faixa], 0);
  const ofertados = saude.canais.find(c => c.canal === 'IFOOD')?.ofertados;
  const paraPratos = (mudar: Partial<FiltrosDeFicha> = {}) => base + '?' + queryDosFiltrosDeFicha({
    ...filtros, tipo: 'PRATO', situacao: 'ativas', pagina: 1, ...mudar,
  });
  return <section aria-label="Indicadores das fichas" className="space-y-2 text-[12px] leading-snug text-suave">
    {!vendas && <p>Vendas, CMV ponderado e curva ABC aguardam pedidos e dados financeiros do iFood conciliados por item e vitrine (C10).</p>}
    <p>Saúde e faróis dos pratos ativos em todas as páginas · Custos e preços atuais da ficha interna.</p>
    <div className="grid min-w-0 grid-cols-2 gap-2 tabular-nums sm:grid-cols-3 xl:grid-cols-5 [&>*]:gap-1.5 [&>*]:!px-3 [&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1 [&_.truncate]:whitespace-normal [&_.truncate]:[overflow-wrap:anywhere]">
      <Metrica rotulo="CMV Teórico · iFood" valor={vendas?.receitaCentavos === 0
        ? semValor('Sem faturamento para calcular o CMV')
        : vendas && vendas.custoCentavos !== null && vendas.receitaCentavos > 0
          ? percentual(vendas.custoCentavos, vendas.receitaCentavos) : pendente}>
        <p className="font-medium text-texto">Meta {ifood?.metaBp != null ? formatarPontosBase(ifood.metaBp) : pendente}</p>
        <p>Custo físico vendido ÷ receita do período. Taxas à parte.</p>
      </Metrica>
      <Metrica rotulo="Distribuição dos faróis" valor={calculadas === undefined || ofertados === undefined ? pendente :
        <>{inteiro(calculadas)} <span className="font-sans text-[12px] font-normal text-suave">de {inteiro(ofertados)} no iFood</span></>}>
        {!!calculadas && ifood && <div aria-hidden className="flex h-2 overflow-hidden rounded-full">
          {FAIXAS_DO_CMV.map(faixa => <span key={faixa} className="flex [&>span]:w-full [&>span]:rounded-none" style={{ width: 100 * ifood.farois[faixa] / calculadas + '%' }}><AmostraDaFaixa faixa={faixa} /></span>)}
        </div>}
        {ifood && <div className="flex flex-wrap items-center justify-between">
          {FAIXAS_DO_CMV.map(faixa => {
            const n = ifood.farois[faixa];
            const nome = APRESENTACAO_DA_FAIXA[faixa].rotulo + ' · ' + inteiro(n);
            const amostra = <><AmostraDaFaixa faixa={faixa} />{inteiro(n)}</>;
            const classe = 'inline-flex min-h-8 min-w-6 items-center justify-center gap-0.5 rounded';
            return n > 0 ? <Link key={faixa} className={classe + ' font-semibold text-texto underline underline-offset-2'}
              href={paraPratos({ faixasCmv: [{ canal: 'IFOOD', faixa }] })} title={nome} aria-label={'Filtrar iFood · ' + nome}>{amostra}</Link>
              : <span key={faixa} className={classe}><span className="sr-only">{APRESENTACAO_DA_FAIXA[faixa].rotulo} </span>{amostra}</span>;
          })}
        </div>}
        {calculadas === 0 && <p>Sem faixas calculadas.</p>}
      </Metrica>
      <Metrica rotulo="Saúde das fichas" valor={inteiro(prontos) + ' / ' + inteiro(pratos)} href={pratos ? paraPratos() : undefined}>
        {!!pratos && <Barra valor={prontos} total={pratos} tom="ok" rotulo="Pratos prontos em todos os canais ofertados" />}
        <p>{inteiro(prontos)} {prontos === 1 ? 'pronto' : 'prontos'} · {inteiro(pratos - prontos)} {pratos - prontos === 1 ? 'pendente' : 'pendentes'}</p>
        <p>CMV em todos os canais ofertados.</p>
      </Metrica>
      <Metrica rotulo="Vendas no período" valor={vendas ? inteiro(vendas.unidades) : pendente}>
        <p className="font-semibold text-texto">{vendas ? formatarDinheiro(vendas.receitaCentavos) : pendente}</p>
        <p>Unidades e valor vendido no iFood.</p>
      </Metrica>
      <Metrica rotulo="Curva ABC · faturamento" valor={!vendas ? pendente
        : vendas.receitaCentavos ? <span className="sr-only">Receita por classe</span> : semClasse}>
        <Curva vendas={vendas} />
      </Metrica>
    </div>
    <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label="Legenda dos faróis">
      {FAIXAS_DO_CMV.map(faixa => <li key={faixa} className="flex items-center gap-1"><AmostraDaFaixa faixa={faixa} />{APRESENTACAO_DA_FAIXA[faixa].rotulo}</li>)}
    </ul>
  </section>;
}

export function DadosDaFicha({ preco, venda, celulas = false }: {
  preco: number | null;
  venda?: ResultadoFicha;
  celulas?: boolean;
}) {
  const campos = [
    ['Preço interno iFood', preco === null ? pendente : formatarDinheiro(preco)],
    ['Unidades', venda ? inteiro(venda.unidades) : pendente],
    ['Valor vendido', venda ? formatarDinheiro(venda.receitaCentavos) : pendente],
    ['ABC', venda ? venda.classe ?? semClasse : pendente],
  ] as const;
  if (celulas) return <>{campos.map(([nome, valor]) => <td key={nome} className="hidden whitespace-nowrap px-2 text-right text-[13px] xl:table-cell">{valor}</td>)}</>;
  return <dl className="grid min-w-0 grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
    {campos.map(([nome, valor]) => <div key={nome}><dt className="text-suave">{nome}</dt><dd className="font-semibold tabular-nums text-texto [overflow-wrap:anywhere]">{valor}</dd></div>)}
  </dl>;
}
