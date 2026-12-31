import { ICONE_DE_ACAO } from './acao-quadrada';
// Scanner avoid-ai-design, SD4d (P2) aceito: "Prato · rende 1 porção" e "R$ 3,20 · R$ 1,60 por porção" seguem o subtítulo do contrato ("Rede Completa · N fichas") como linha de apoio, igual aos insumos da 1.1. (O ignore do scanner não aceita id com minúscula.)
/**
 * Lista de fichas técnicas (1.2), a MESMA para o nível 1 e para a pessoa do
 * parceiro. Recebe a página já lida pelo cliente do portão de quem chama.
 * Tabela densa do kit Corporativo com a foto em miniatura (bate o olho e
 * sabe o que é); abaixo de 640 px vira cartões. Filtros e página na URL.
 * Custo incompleto aparece como selo, nunca como um número baixo.
 */

import Link from 'next/link';
import { Fragment, type CSSProperties } from 'react';
import { ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { validadesEmTexto } from '@/lib/erp/validade';
import type { LinhaDeFicha } from '@/lib/erp/fichas';
import type { CustoDaFicha } from '@/lib/erp/ficha-campos';

/** N.5: a linha como a tela recebe; `custo` null = visão operacional (o servidor não mandou o número). */
export type LinhaNaTela = Omit<LinhaDeFicha, 'custo'> & { custo: CustoDaFicha | null };

/** N.5: tira os custos da página para quem só opera (o número não sai do servidor). */
export const linhasSemCusto = (linhas: readonly LinhaDeFicha[]): LinhaNaTela[] => linhas.map((l) => ({ ...l, custo: null }));
import {
  custoIncompleto,
  motivoSemSubtotal,
  FICHAS_POR_PAGINA,
  formatarRendimento,
  porUnidadeDeRendimento,
  queryDosFiltrosDeFicha,
  temFiltroDeFicha,
  TIPOS_DE_FICHA,
  type FiltrosDeFicha,
  type FiltroDoCmv,
} from '@/lib/erp/ficha-campos';
import { formatarFracao } from '@/lib/erp/unidades';
import { classeDeBotao } from '../../ui/estilos';
import { Paginacao } from '../../ui/paginacao';
import { Painel, Selo, Vazio } from '../../ui/superficies';
import { Miniatura } from './miniatura';
import { CANAIS } from '@/lib/erp/canal-campos';
import { STATUS_DO_CMV, type CmvDoCanal } from '@/lib/erp/cmv-produto-campos';
import type { FiltroDaFaixaDoCmv } from '@/lib/erp/cmv-faixas-campos';
import { APRESENTACAO_DA_FAIXA, AVISO_DO_ARREDONDAMENTO } from './farol';
import { ExplicacaoNoPonto } from '../../ui/ponto-de-ajuda';
import { TextoClassificacao } from './texto-classificacao';
import { CmvCompacto, CmvPorCanalCompacto, LinkDosDetalhesDoCmv } from './cmv-compacto';
import { DadosDaFicha } from './resultados';
import type { ResultadoVendas } from '@/lib/erp/ficha-vendas';

function hrefCom(base: string, f: FiltrosDeFicha, mudar: Partial<FiltrosDeFicha>): string {
  const q = queryDosFiltrosDeFicha({ ...f, pagina: 1, ...mudar });
  return q ? `${base}?${q}` : base;
}

function hrefDoDetalhe(base: string, id: string, f: FiltrosDeFicha): string {
  const q = queryDosFiltrosDeFicha(f);
  return q ? `${base}/${id}?de=${encodeURIComponent(q)}` : `${base}/${id}`;
}

/** F4: caneta e lixeira de 44 x 44, com o nome da ficha no rótulo (o leitor de tela diz qual linha é). */
function AcoesDaFicha({ l, base, f, empilhado = false }: { l: { id: string; nome: string; ativa: boolean }; base: string; f: FiltrosDeFicha; empilhado?: boolean }) {
  const q = queryDosFiltrosDeFicha(f);
  const de = q ? `?de=${encodeURIComponent(q)}` : '';
  return (
    <span className={`inline-flex gap-1.5 ${empilhado ? 'flex-col' : ''}`}>
      {l.ativa ? (
        <Link href={`${base}/${l.id}/editar${de}`} className={ICONE_DE_ACAO} aria-label={`Editar ${l.nome}`} title="Editar">
          <Pencil size={16} aria-hidden />
        </Link>
      ) : (
        // Desativada não se edita: reative no detalhe. O espaço fica para as lixeiras alinharem.
        !empilhado && <span aria-hidden className="inline-block h-11 w-11 shrink-0" />
      )}
      <Link href={`${base}/${l.id}/remover${de}`} className={ICONE_DE_ACAO} aria-label={`Remover ${l.nome}`} title="Remover">
        <Trash2 size={16} aria-hidden />
      </Link>
    </span>
  );
}

/** Custo por porção (ou kg); `empilhado` (celular): o "por porção" vai embaixo e o nome ganha espaço. */
function CustoPorRende({ l, empilhado = false }: { l: LinhaDeFicha; empilhado?: boolean }) {
  const motivo = motivoSemSubtotal(l.custo);
  if (motivo) return <span className="block text-[12px] text-suave">—<span className="block">{motivo}</span></span>;
  if (custoIncompleto(l.custo)) return <Selo tom="alerta">{empilhado ? 'Incompleto' : 'Custo incompleto'}</Selo>;
  return (
    <span className={empilhado ? 'block' : 'whitespace-nowrap'}>
      <span className={`font-semibold text-texto ${empilhado ? 'block' : ''}`}>{formatarFracao(l.custo.porRendimento)}</span>
      <span className={`text-[12px] text-suave ${empilhado ? 'block' : 'ml-1'}`}>{porUnidadeDeRendimento(l.unidadeRendimento, l.tipo)}</span>
    </span>
  );
}

export { FiltrosDasFichas } from './filtros';

function Correspondencias({ pares, faixas }: { pares?: readonly FiltroDoCmv[]; faixas?: readonly FiltroDaFaixaDoCmv[] }) {
  if (!pares?.length && !faixas?.length) return null;
  const grupos = [pares?.length ? `Meta: ${pares.map(p => `${CANAIS[p.canal].curto} · ${STATUS_DO_CMV[p.status].rotulo}`).join('; ')}` : '', faixas?.length ? `Faixa: ${faixas.map(p => `${CANAIS[p.canal].curto} · ${APRESENTACAO_DA_FAIXA[p.faixa].rotulo}`).join('; ')}` : ''].filter(Boolean);
  return <span className="block break-words text-[12px] leading-snug text-suave">Corresponde: {grupos.join('; ')}.</span>;
}

export function TelaListaFichas({
  base,
  filtros: f,
  linhas,
  total,
  pagina,
  paginas,
  novaHref,
  importarHref,
  cmv,
  vendas,
  correspondenciasCmv,
  correspondenciasFaixasCmv,
  acoes = false,
}: {
  /** /erp/fichas ou /rodolfo/erp/<slug>/fichas */
  base: string;
  filtros: FiltrosDeFicha;
  linhas: LinhaNaTela[];
  total: number;
  pagina: number;
  paginas: number;
  /** Quem cria (e não está bloqueado) vê os atalhos no vazio. */
  novaHref?: string;
  importarHref?: string;
  /** N.2: preço, CMV e farol por canal das fichas de prato (só para quem vê preços; nem sai do servidor para os outros). */
  cmv?: ReadonlyMap<string, CmvDoCanal[]>;
  vendas?: ResultadoVendas;
  correspondenciasCmv?: ReadonlyMap<string, FiltroDoCmv[]>;
  correspondenciasFaixasCmv?: ReadonlyMap<string, FiltroDaFaixaDoCmv[]>;
  /** F4: caneta e lixeira na linha (quem edita fichas e não está bloqueado; a página e a action conferem de novo). */
  acoes?: boolean;
}) {
  if (total === 0) {
    return (
      <Painel>
        {temFiltroDeFicha(f) ? (
          <Vazio
            titulo="Nada encontrado com esses filtros."
            acao={
              <Link href={base} className={classeDeBotao('secundario')}>
                Limpar filtros
              </Link>
            }
          >
            {f.tipo === 'PRE_PREPARO' && (f.cmv.length > 0 || f.faixasCmv.length > 0) ? 'Pré-preparos não são vendidos por canal. Retire os filtros de CMV para vê-los.' : 'A busca e os filtros continuam acima, como você deixou.'}
          </Vazio>
        ) : (
          <Vazio
            titulo="Nenhuma ficha técnica ainda."
            acao={
              novaHref ? (
                <span className="flex flex-wrap justify-center gap-2">
                  <Link href={novaHref} className={classeDeBotao('primario')}>
                    Montar a primeira ficha
                  </Link>
                  {importarHref && (
                    <Link href={importarHref} className={classeDeBotao('secundario')}>
                      Importar planilha
                    </Link>
                  )}
                </span>
              ) : undefined
            }
          >
            {novaHref
              ? 'Comece pelos campeões de venda: a receita, a foto e quanto custa cada porção.'
              : 'Quem cuida das receitas ainda não montou nenhuma.'}
          </Vazio>
        )}
      </Painel>
    );
  }

  // N.5: a página inteira vem com ou sem custos (o servidor decide pela permissão).
  const verCustos = linhas.every((l) => l.custo !== null);
  const precos = verCustos ? cmv : undefined;
  const indisponivel = <span className="block text-[12px] text-suave">Dados indisponíveis · confira os produtos de venda.</span>;
  const dados = (id: string) => ({
    preco: precos?.get(id)?.find(x => x.canal === 'IFOOD' && x.ofertado)?.precoCentavos ?? null,
    venda: vendas?.porFicha.get(id),
  });
  const de = (pagina - 1) * FICHAS_POR_PAGINA + 1;
  const ate = de + linhas.length - 1;

  return (
    <Painel semRespiro>
      {/* Celular: lista agrupada da Apple (decisão 533). O separador começa onde começa o nome, depois da miniatura (16 + 44 + 12 px).
          Editar e Remover ficam numa linha própria, embaixo, como na lista de insumos; ao lado, apertavam o nome (8 a 9 linhas a 320 px). */}
      <ul className="ff-lista-agrupada sm:hidden" style={{ '--ff-recuo-da-lista': '72px' } as CSSProperties}>
        {linhas.map((l) => (
          <li key={l.id}>
            <div className="flex items-center">
            <Link href={hrefDoDetalhe(base, l.id, f)} className="ff-transicao flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-3 hover:bg-texto/[0.03]">
              <Miniatura base={base} id={l.id} foto={l.foto} />
              <span className="min-w-0 flex-1">
                <span className={`block break-words text-[17px] font-medium leading-snug [overflow-wrap:anywhere] ${l.ativa ? 'text-texto' : 'text-suave'}`}>{l.nome}</span>
                <span className="block truncate text-[13px] text-suave">
                  {TIPOS_DE_FICHA[l.tipo]} · rende {formatarRendimento(l.rendimentoMilesimos, l.unidadeRendimento, l.tipo)}
                  {!l.ativa && ' · Desativada'}
                </span>
                {/* 1.5 (herança d): validade em linha própria, quebrando em vez de cortar. */}
                {(l.consumoImediato || validadesEmTexto(l.validades)) && <span className="mt-0.5 block text-[13px] leading-snug text-suave">{l.consumoImediato ? 'Consumo imediato' : validadesEmTexto(l.validades)}</span>}
              </span>
              {l.custo && (
                <span className="shrink-0 text-right text-sm tabular-nums">
                  <CustoPorRende l={{ ...l, custo: l.custo }} empilhado />
                </span>
              )}
              <ChevronRight size={16} aria-hidden className="ff-seta-da-linha" />
            </Link>
            </div>
            {(l.classificacao.secao || l.classificacao.subsecao || (precos && l.tipo === 'PRATO') || correspondenciasCmv?.get(l.id)?.length || correspondenciasFaixasCmv?.get(l.id)?.length) ? <div className="min-w-0 space-y-2 px-4 pb-3">
              <TextoClassificacao classificacao={l.classificacao} />
              <Correspondencias pares={correspondenciasCmv?.get(l.id)} faixas={correspondenciasFaixasCmv?.get(l.id)} />
              {precos?.get(l.id) && <CmvPorCanalCompacto contas={precos.get(l.id)!} href={hrefDoDetalhe(base, l.id, f)} nome={l.nome} />}
              {precos && l.tipo === 'PRATO' && (precos.has(l.id) ? <DadosDaFicha {...dados(l.id)} /> : indisponivel)}
            </div> : null}
            {acoes && (
              <div className="-mt-1 flex justify-end px-3 pb-1.5">
                <AcoesDaFicha l={l} base={base} f={f} />
              </div>
            )}
          </li>
        ))}
      </ul>

      <table className="hidden w-full text-sm sm:table">
        <caption className="sr-only">
          Fichas técnicas, {total} no total.{verCustos ? ' Custo = soma dos insumos pelo custo de referência; por porção = custo dividido pelo rendimento.' : ''}
        </caption>
        <thead>
          <tr className="bg-forte text-left text-[12px] text-suave">
            <th scope="col" className="h-10 pl-4 pr-3 font-semibold sm:pl-5">
              Ficha
            </th>
            <th scope="col" className="hidden h-10 px-3 font-semibold 2xl:table-cell">
              Rende
            </th>
            <th scope="col" className={`h-10 px-3 text-right font-semibold ${verCustos ? `hidden ${precos ? '' : 'md:table-cell'}` : ''}`}>
              Itens
            </th>
            {verCustos && (
              <>
                <th scope="col" className="hidden h-10 px-3 text-right font-semibold 2xl:table-cell">
                  Custo da receita
                </th>
                <th scope="col" className="h-10 px-3 text-right font-semibold">
                  Por porção ou kg
                </th>
              </>
            )}
            {precos && ['CMV iFood', 'Preço interno iFood', 'Unidades', 'Valor vendido', 'ABC'].map(nome => (
              <th key={nome} scope="col" className="hidden h-10 px-2 text-right font-semibold xl:table-cell">{nome}</th>
            ))}
            <th scope="col" className={`hidden h-10 px-3 pr-5 font-semibold ${precos ? '' : 'lg:table-cell'}`}>
              Situação
            </th>
            {acoes && (
              <th scope="col" className="h-10 px-3 pr-5 text-right font-semibold">
                <span className="sr-only">Ações</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {linhas.map((l) => (
            <Fragment key={l.id}>
            <tr className="ff-transicao border-t border-linha hover:bg-texto/[0.03]">
              <td className="py-2 pl-4 pr-3 sm:pl-5">
                <div className="flex min-w-0 items-center gap-3">
                  <Miniatura base={base} id={l.id} foto={l.foto} />
                  <div className="min-w-0">
                    <Link
                      href={hrefDoDetalhe(base, l.id, f)}
                      className={`ff-transicao rounded-[5px] font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere] ${l.ativa ? 'text-texto' : 'text-suave'}`}
                    >
                      {l.nome}
                    </Link>
                    <TextoClassificacao classificacao={l.classificacao} />
                    <Correspondencias pares={correspondenciasCmv?.get(l.id)} faixas={correspondenciasFaixasCmv?.get(l.id)} />
                    <div className="max-w-[19rem] break-words text-[12px] text-suave">
                      {TIPOS_DE_FICHA[l.tipo]}
                      <span className="2xl:hidden"> · rende {formatarRendimento(l.rendimentoMilesimos, l.unidadeRendimento, l.tipo)}</span>
                      {l.preparos > 0 ? ` · com ${l.preparos === 1 ? '1 pré-preparo' : `${l.preparos} pré-preparos`}` : ''}
                      {l.descricao ? ` · ${l.descricao}` : ''}
                      <span className={precos ? '' : 'lg:hidden'}>{!l.ativa && ' · Desativada'}</span>
                    </div>
                    {(l.consumoImediato || validadesEmTexto(l.validades)) && <div className="text-[12px] leading-snug text-suave">{l.consumoImediato ? 'Consumo imediato' : validadesEmTexto(l.validades)}</div>}
                    {precos?.get(l.id)?.length ? <div className="hidden xl:block">
                      <details>
                        <summary className="cursor-pointer py-1 text-[12px] font-medium text-suave">CMV da loja e delivery</summary>
                        <dl className="flex flex-wrap gap-3 py-2">
                          {precos.get(l.id)!.filter(x => x.canal !== 'IFOOD').map(x => <div key={x.canal}>
                            <dt className="text-[12px] text-suave">{CANAIS[x.canal].curto}</dt>
                            <dd><CmvCompacto conta={x} /></dd>
                          </div>)}
                        </dl>
                      </details>
                      <LinkDosDetalhesDoCmv href={hrefDoDetalhe(base, l.id, f)} nome={l.nome} />
                    </div> : null}
                  </div>
                </div>
              </td>
              <td className="hidden whitespace-nowrap px-3 py-2 text-suave 2xl:table-cell">
                {formatarRendimento(l.rendimentoMilesimos, l.unidadeRendimento, l.tipo)}
              </td>
              <td className={`px-3 py-2 text-right text-suave ${verCustos ? `hidden ${precos ? '' : 'md:table-cell'}` : ''}`}>{l.itens}</td>
              {l.custo && (
                <>
                  <td className="hidden whitespace-nowrap px-3 py-2 text-right 2xl:table-cell">
                    {motivoSemSubtotal(l.custo) ? '—' : custoIncompleto(l.custo) ? (
                      <span className="text-suave" title={`Falta preço em: ${l.custo.faltaPreco.join(', ')}`}>
                        {formatarFracao(l.custo.total)} parcial
                      </span>
                    ) : (
                      formatarFracao(l.custo.total)
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <CustoPorRende l={{ ...l, custo: l.custo }} />
                    {!motivoSemSubtotal(l.custo) && <span className="block text-[12px] text-suave 2xl:hidden">Receita: {formatarFracao(l.custo.total)}{custoIncompleto(l.custo) ? ' parcial' : ''}</span>}
                  </td>
                </>
              )}
              {precos &&
                (precos.get(l.id) ? (
                  <>
                    <td className="hidden w-28 px-2 py-2 text-right xl:table-cell">
                      {precos.get(l.id)!.filter(x => x.canal === 'IFOOD').map(x => <CmvCompacto key={x.canal} conta={x} />)}
                    </td>
                    <DadosDaFicha {...dados(l.id)} celulas />
                  </>
                ) : (
                  <td colSpan={5} className="hidden px-3 py-2 pr-5 text-right text-[12px] text-suave xl:table-cell">
                    {l.tipo === 'PRATO' ? indisponivel : 'não se vende'}
                  </td>
                ))}
              <td className={`hidden py-2 pl-3 pr-5 ${precos ? '' : 'lg:table-cell'}`}>
                {l.ativa ? <Selo tom="ok">Ativa</Selo> : <Selo>Desativada</Selo>}
              </td>
              {acoes && (
                <td className="whitespace-nowrap py-2 pl-3 pr-5 text-right">
                  <AcoesDaFicha l={l} base={base} f={f} />
                </td>
              )}
            </tr>
            {precos && l.tipo === 'PRATO' ? <tr className="xl:hidden">
              <td colSpan={2 + (acoes ? 1 : 0)} className="px-5 pb-3 pt-1">
                {precos.has(l.id) ? <>
                  <CmvPorCanalCompacto contas={precos.get(l.id)!} href={hrefDoDetalhe(base, l.id, f)} nome={l.nome} />
                  <DadosDaFicha {...dados(l.id)} />
                </> : indisponivel}
              </td>
            </tr> : null}
            </Fragment>
          ))}
        </tbody>
      </table>

      {precos && (
        <ExplicacaoNoPonto ponto="conta" className="hidden border-t border-linha px-5 py-1.5 2xl:block">
          <p className="hidden border-t border-linha px-5 py-2.5 text-[12px] text-suave 2xl:block">
            CMV = custo físico (insumos + embalagens do canal) ÷ o preço que você definiu; a taxa do iFood fica fora. Cada canal tem o seu farol. Sem
            custo completo ou preço definido: sem dados (a sugestão não conta como preço). Sem meta, a faixa ainda pode ser calculada.
          </p>
        </ExplicacaoNoPonto>
      )}
      {precos && <p className="border-t border-linha px-4 py-2 text-[12px] text-suave sm:px-5">{AVISO_DO_ARREDONDAMENTO}</p>}
      <Paginacao
        de={de}
        ate={ate}
        total={total}
        singular="ficha"
        plural="fichas"
        anterior={pagina > 1 ? hrefCom(base, f, { pagina: pagina - 1 }) : null}
        proxima={pagina < paginas ? hrefCom(base, f, { pagina: pagina + 1 }) : null}
      />
    </Painel>
  );
}
