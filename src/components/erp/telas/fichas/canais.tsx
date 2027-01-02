/**
 * Telas da precificação dentro da ficha técnica (1.9), comuns ao nível 1 e à
 * pessoa do parceiro: "Embalagens por canal" de uma ficha de prato e "Canais
 * de venda", a aba Precificação (como cada canal entra no custo + a taxa do iFood do parceiro). As
 * rotas só resolvem contexto e permissão e passam dados e actions prontos.
 */

import { HistoricoRecolhivel } from '../historico/historico-recolhivel';
import Link from 'next/link';
import type { CustoPorCanal, EmbalagemDoFormulario } from '@/lib/erp/canais';
import type { FichaDetalhada } from '@/lib/erp/fichas';
import type { LinhaDeHistorico } from '@/lib/erp/historico';
import { CANAIS, contaDaTaxa, ORDEM_DOS_CANAIS, taxaACadaDezReais, taxaSobrePreco, taxaTotalBp, type CanalVenda, type TaxaDoCanal } from '@/lib/erp/canal-campos';
import { formatarFracao, formatarPontosBase, pontosBaseParaCampo, quantidadeParaCampo, UNIDADES } from '@/lib/erp/unidades';
import { COR } from '@/lib/erp/modulos';
import { PageHeader } from '../../ui/cabecalho';
import { Aviso, Painel, Selo, Vazio } from '../../ui/superficies';
import { TrilhaDaPagina } from '../../shell/trilha';
import type { AcaoDeCadastro } from '../cadastro/estado';
import { Voltar } from '../cadastro/partes';
import { classeDeBotao } from '../../ui/estilos';
import { ListaHistorico } from '../historico/lista-historico';
import { fraseDoFeitoDaFicha } from './estado';
import { FormEmbalagens, type LinhaDaEmbalagem } from './form-embalagens';
import { precosDasEmbalagens } from './conta-das-embalagens';
import { FormTaxaDoIfood } from './form-taxa';
import { FormMargensAlvo } from './form-margens';
import { FormMetasDeCmv } from './form-metas-cmv';
import { FormFaixasDeCmv } from './form-faixas-cmv';
import { IntervalosDoFarol } from './farol';
import type { ConfiguracaoDoFarol } from '@/lib/erp/cmv-faixas-campos';
import type { AcaoConfiguracao } from '@/lib/erp/canal-config-campos';
import { ExplicacaoNoPonto } from '../../ui/ponto-de-ajuda';

export function TelaEmbalagensDaFicha({
  ficha,
  canais,
  base,
  contexto,
  acao,
  opcoes,
  bloqueio,
  novoInsumo,
  feito,
  podeConferirPrecos,
  de = '',
}: {
  ficha: FichaDetalhada;
  canais: CustoPorCanal;
  base: string;
  contexto: string;
  acao: AcaoDeCadastro;
  opcoes: EmbalagemDoFormulario[];
  bloqueio: string | null;
  novoInsumo?: string;
  feito?: string;
  podeConferirPrecos: boolean;
  de?: string;
}) {
  const busca = de ? `?de=${encodeURIComponent(de)}` : '';
  const volta = `${base}/${ficha.id}${podeConferirPrecos ? '' : '/editar'}${busca}`;
  const mensagem = fraseDoFeitoDaFicha(feito);
  const inicial: LinhaDaEmbalagem[] = canais.embalagens.map((e) => {
    const q = quantidadeParaCampo(e.quantidadeMilesimos, e.unidade);
    return { canal: e.canal, insumoId: e.insumoId, quantidade: q.texto, unidade: q.escala === 'menor' ? UNIDADES[e.unidade].menor : UNIDADES[e.unidade].sigla };
  });
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <TrilhaDaPagina itens={[{ rotulo: ficha.nome, href: volta }, { rotulo: 'Embalagens por canal' }]} />
      <Voltar href={volta}>Voltar para {ficha.nome}</Voltar>
      <PageHeader icone="canais" cor={COR.fichas} titulo="Embalagens por canal" subtitulo={`${contexto} · ${ficha.nome} · o que vai junto em cada porção`} />
      {mensagem && <Aviso tom="ok" titulo={mensagem} />}
      <p className="text-sm leading-relaxed text-suave">
        Receita salva: a Loja usa os insumos da receita. Delivery próprio e iFood acrescentam as embalagens configuradas aqui.
        {' '}A quantidade é por porção de cada produto, inclusive a sacola. Configure apenas o uso que ainda não está na receita; usos diferentes do mesmo insumo podem coexistir.
        {' '}Salvar esta previsão de custo não movimenta estoque. Condimentos comestíveis continuam como ingredientes.
      </p>
      <Link href={`${base}/${ficha.id}/editar${busca}#ficha-materiais`} className={classeDeBotao('secundario')}>Editar receita e embalagens juntas</Link>
      <FormEmbalagens
        acao={acao}
        aqui={`${base}/${ficha.id}/canais${busca}`}
        de={de}
        cancelar={volta}
        opcoes={opcoes}
        inicial={inicial}
        impressao={canais.impressao}
        porcao={{ num: ficha.custo.porRendimento.num.toString(), den: ficha.custo.porRendimento.den.toString() }}
        faltaPreco={ficha.custo.faltaPreco}
        podeConferirPrecos={podeConferirPrecos}
        bloqueio={bloqueio}
        novoInsumo={novoInsumo}
        // Meta, preço escolhido e oferta já lidos com as embalagens (a página exige precos.ver): a sugestão e o CMV aparecem ao vivo.
        precos={precosDasEmbalagens(canais.cmv)}
        // Itens diretos da receita salva: embalagem repetida no canal ganha aviso (Kairu, 31/10), sem bloquear.
        naReceita={ficha.itens.flatMap((i) => (i.insumoId ? [i.insumoId] : []))}
      />
    </div>
  );
}

const O_QUE_ENTRA: Record<(typeof ORDEM_DOS_CANAIS)[number], string> = {
  LOJA: 'Insumos da receita',
  DELIVERY_PROPRIO: 'Insumos + embalagens do delivery (em cada ficha)',
  IFOOD: 'Insumos + embalagens do iFood (em cada ficha); a taxa fica fora do CMV',
};

export function TelaCanaisDeVenda({
  base,
  ofertas,
  contexto,
  taxa,
  versao,
  historico,
  podeEditar,
  podeVerFichas,
  bloqueio,
  acao,
  feito,
  margens,
  versaoDasMargens,
  acaoMargens,
  metas,
  versaoDasMetas,
  acaoMetas,
  faixas,
  versaoDasFaixas,
  acaoFaixas,
}: {
  /** Base das fichas. */
  base: string;
  ofertas?: React.ReactNode;
  contexto: string;
  taxa: TaxaDoCanal | null;
  versao: string;
  historico: LinhaDeHistorico[];
  /** Só quem muda preços (a dona) configura a taxa. */
  podeEditar: boolean;
  /** O atalho "Margem de cada prato" leva à lista de fichas: só com "ver fichas" (a rota recusaria). */
  podeVerFichas: boolean;
  bloqueio: string | null;
  acao: AcaoConfiguracao;
  feito?: string;
  /** 1.10: margem-alvo (líquida) de cada canal e a versão lida. */
  margens: Record<CanalVenda, number | null>;
  versaoDasMargens: string;
  acaoMargens: AcaoConfiguracao;
  /** N.2: meta de CMV de cada canal e a versão lida. */
  metas: Record<CanalVenda, number | null>;
  versaoDasMetas: string;
  acaoMetas: AcaoConfiguracao;
  faixas: ConfiguracaoDoFarol;
  versaoDasFaixas: string;
  acaoFaixas: AcaoConfiguracao;
}) {
  const temMargemAntiga = ORDEM_DOS_CANAIS.some((c) => margens[c] !== null);
  const mensagem = fraseDoFeitoDaFicha(feito);
  return (
    <div className="space-y-6">
      <PageHeader
        icone="canais"
        cor={COR.fichas}
        titulo="Precificação"
        subtitulo={`${contexto} · canais de venda: o que entra no custo do prato em cada um`}
        acao={
          // O preço e o CMV de cada prato já estão na lista de fichas (só para quem vê preços): daqui é um clique.
          podeVerFichas ? (
            <Link href={`${base}?tipo=PRATO`} className={classeDeBotao('secundario')}>
              CMV de cada prato
            </Link>
          ) : undefined
        }
      />
      {mensagem && <Aviso tom="ok" titulo={mensagem} />}
      {ofertas}
      {ofertas && <h2 className="font-serif text-xl font-semibold text-texto">Configuração dos canais</h2>}
      {/* QA-03 (24/10): a coluna de alterações só vai ao lado a partir de 1280 px; no tablet ela desce e a tabela e as metas ganham a largura toda. */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Painel titulo="Como cada canal entra no custo" subtitulo="Vale para todas as fichas de prato; as embalagens e o preço se escolhem em cada ficha" semRespiro>
            {/* No celular, a descrição fica sob o canal. As três colunas visíveis
                dividem a largura do painel, mesmo com uma fonte de sistema larga. */}
            <table className="w-full text-sm max-sm:table-fixed max-sm:[overflow-wrap:anywhere] max-sm:[&_:is(th,td)]:px-1.5">
              <caption className="sr-only">Canais de venda: o que entra no custo e o que o canal cobra sobre o preço.</caption>
              <thead>
                <tr className="bg-forte text-left text-[12px] text-suave">
                  <th scope="col" className="h-10 pl-4 pr-3 font-semibold max-sm:w-[36%] sm:pl-5">
                    Canal
                  </th>
                  <th scope="col" className="hidden h-10 px-3 font-semibold sm:table-cell">
                    O que entra no custo
                  </th>
                  <th scope="col" className="h-10 px-3 text-right font-semibold max-sm:w-[38%]">
                    Sobre o preço
                  </th>
                  <th scope="col" className="h-10 pl-3 pr-4 text-right font-semibold sm:pr-5">
                    Meta de CMV
                  </th>
                </tr>
              </thead>
              <tbody>
                {ORDEM_DOS_CANAIS.map((c) => (
                  <tr key={c} className="border-t border-linha align-top">
                    <th scope="row" className="py-2.5 pl-4 pr-3 text-left font-medium text-texto sm:pl-5">
                      {CANAIS[c].rotulo}
                      <span className="block text-[12px] font-normal text-suave sm:hidden">{O_QUE_ENTRA[c]}</span>
                    </th>
                    <td className="hidden px-3 py-2.5 text-suave sm:table-cell">{O_QUE_ENTRA[c]}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums sm:whitespace-nowrap">
                      {c !== 'IFOOD' ? (
                        <span className="text-suave">nada</span>
                      ) : taxa ? (
                        <span className="font-semibold text-texto">{formatarPontosBase(taxaTotalBp(taxa))}</span>
                      ) : (
                        <Selo tom="alerta"><span className="min-w-0 text-center max-sm:whitespace-normal">Não configurada</span></Selo>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right tabular-nums sm:whitespace-nowrap sm:pr-5">
                      {metas[c] === null ? <span className="text-suave">sem meta</span> : <span className="font-semibold text-texto">{formatarPontosBase(metas[c]!)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Painel>

          <Painel titulo="Taxa do iFood" subtitulo="Está no seu contrato com o iFood: o plano (comissão) e o pagamento pelo app">
            {podeEditar ? (
              <FormTaxaDoIfood
                acao={acao}
                aqui={`${base}/canais`}
                versao={versao}
                inicial={{
                  comissao: taxa ? pontosBaseParaCampo(taxa.comissaoBp) : '',
                  pagamento: taxa ? pontosBaseParaCampo(taxa.pagamentoBp) : '',
                }}
                bloqueio={bloqueio}
                variante="secundario"
              />
            ) : taxa ? (
              <p className="text-[15px] tabular-nums text-texto">
                {contaDaTaxa(taxa)}. A cada R$ 10,00 de venda, {taxaACadaDezReais(taxaTotalBp(taxa))} ficam com o iFood.
              </p>
            ) : (
              <p className="text-[15px] text-texto">Ainda não configurada: o resultado após os custos informados fica pendente. O custo físico, o CMV e a sugestão pela meta continuam disponíveis. Quem cuida dos preços configura a taxa aqui.</p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 border-t border-linha pt-3 text-[12px] text-suave">
              <ExplicacaoNoPonto ponto="porcentagens">
                <span>As duas porcentagens são sobre o preço do prato. Mensalidade do plano e taxa de entrega não entram aqui: são do mês e do pedido, não do prato.</span>
              </ExplicacaoNoPonto>
              {taxa ? <span>{`Se vender a R$ 30,00 no iFood, ${formatarFracao(taxaSobrePreco(3000, taxaTotalBp(taxa)))} ficam com ele.`}</span> : null}
            </div>
          </Painel>

          <Painel titulo="Meta de CMV por canal" subtitulo="Quanto do preço o custo físico do prato pode ser: comanda a sugestão de preço e a comparação com a meta">
            {podeEditar ? (
              <FormMetasDeCmv acao={acaoMetas} aqui={`${base}/canais`} versao={versaoDasMetas} inicial={metas} bloqueio={bloqueio} />
            ) : (
              <p className="text-[15px] tabular-nums text-texto">
                {ORDEM_DOS_CANAIS.map((c) => `${CANAIS[c].rotulo}: ${metas[c] === null ? 'sem meta' : formatarPontosBase(metas[c]!)}`).join(' · ')}. Quem cuida dos preços muda aqui.
              </p>
            )}
          </Painel>

          <Painel titulo="Faixas do farol de CMV" subtitulo="Classifique o CMV de cada canal. Os limites não alteram a meta nem os preços definidos">
            {podeEditar ? <FormFaixasDeCmv acao={acaoFaixas} aqui={`${base}/canais`} versao={versaoDasFaixas} inicial={faixas} bloqueio={bloqueio} /> : <div className="space-y-5">{ORDEM_DOS_CANAIS.map(canal => <section key={canal} className="space-y-2"><h3 className="text-[15px] font-semibold">{CANAIS[canal].rotulo}</h3><IntervalosDoFarol cortes={faixas[canal]} /></section>)}</div>}
          </Painel>

          {/* A margem-alvo (1.10) não comanda mais a sugestão. Fica guardada, à vista e editável para quem já tinha. */}
          {temMargemAntiga && (
            <Painel titulo="Margem-alvo (registro antigo)" subtitulo="Não comanda mais o preço sugerido: a meta de CMV acima substituiu. Nenhum valor foi apagado nem convertido">
              <details>
                <summary className="min-h-11 cursor-pointer py-2 text-[14px] text-texto">
                  {ORDEM_DOS_CANAIS.map((c) => `${CANAIS[c].rotulo}: ${margens[c] === null ? 'sem alvo' : formatarPontosBase(margens[c]!)}`).join(' · ')}
                </summary>
                {podeEditar && (
                  <div className="mt-3">
                    <FormMargensAlvo acao={acaoMargens} aqui={`${base}/canais`} versao={versaoDasMargens} inicial={margens} taxa={taxa} bloqueio={bloqueio} />
                  </div>
                )}
              </details>
            </Painel>
          )}
        </div>
        <aside className="min-w-0" aria-label="Alterações da taxa">
          <HistoricoRecolhivel chave={base} quantidade={historico.length} titulo="Últimas alterações" semRespiro>
            {historico.length === 0 ? <Vazio>Nada registrado ainda.</Vazio> : <ListaHistorico linhas={historico} compacta doCadastro="Canais de venda" />}
          </HistoricoRecolhivel>
        </aside>
      </div>
    </div>
  );
}
