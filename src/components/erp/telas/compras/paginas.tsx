/**
 * Montagem das telas de compras comuns ao nível 1 e à pessoa do parceiro:
 * lançar/editar nota e novo/editar fornecedor. As rotas só resolvem contexto
 * e permissão e passam dados e actions prontos.
 */

import type { FormularioDeNota, FornecedorDetalhado, NotaDetalhada } from '@/lib/erp/compras';
import { valoresDaNota } from '@/lib/erp/compras';
import { formatarCep, formatarDocumento, formatarWhatsapp, hojeNoRio } from '@/lib/erp/compra-campos';
import { rotuloDaVolta } from '@/lib/erp/volta';
import { COR } from '@/lib/erp/modulos';
import type { AvisoDePeriodos } from '@/lib/erp/periodo-fechado-campos';
import { PageHeader } from '../../ui/cabecalho';
import { TrilhaDaPagina } from '../../shell/trilha';
import { Aviso } from '../../ui/superficies';
import { TextoComPonto } from '../../ui/ponto-de-ajuda';
import { Voltar } from '../cadastro/partes';
import type { AcaoDeNota } from './estado';
import type { AcaoDeCadastro } from '../cadastro/estado';
import { FormFornecedor, type ValoresDoFornecedor } from './form-fornecedor';
import { FormNota, type ValoresDaNota } from './form-nota';

export function TelaFormNota({
  nota,
  base,
  contexto,
  opcoes,
  lojaSugerida,
  pedido,
  acao,
  bloqueio,
  periodos,
  novoFornecedor,
  novoInsumo,
  retornoDoLancamento,
  voltarParaInicio = false,
}: {
  /** Ausente = lançar. */
  nota?: NotaDetalhada;
  base: string;
  contexto: string;
  opcoes: FormularioDeNota;
  /** A loja da visão do topo, quando é uma loja. */
  lojaSugerida?: string;
  pedido?: { id: string; fornecedorId: string; lojaId: string };
  acao: AcaoDeNota;
  bloqueio: string | null;
  periodos: AvisoDePeriodos;
  novoFornecedor?: string;
  novoInsumo?: string;
  retornoDoLancamento?: { lojaId: string; chave: string } | null;
  voltarParaInicio?: boolean;
}) {
  const hoje = hojeNoRio();
  const inicial: ValoresDaNota = nota
    ? valoresDaNota(nota)
    : {
        lojaId: pedido?.lojaId ?? (lojaSugerida && opcoes.lojas.some((l) => l.id === lojaSugerida) ? lojaSugerida : opcoes.lojas.length === 1 ? opcoes.lojas[0].id : ''),
        fornecedorId: pedido?.fornecedorId ?? '',
        numero: '',
        serie: '',
        data: hoje,
        frete: '',
        total: '',
        itens: [],
      };
  const volta = nota ? `${base}/${nota.id}` : pedido ? `${base}/pedidos/${pedido.id}` : voltarParaInicio ? base.replace(/\/compras$/, '') : base;
  const lancada = !nota && retornoDoLancamento && opcoes.lojas.some((l) => l.id === retornoDoLancamento.lojaId) ? retornoDoLancamento : null;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <TrilhaDaPagina itens={nota ? [{ rotulo: nota.rotulo, href: volta }, { rotulo: 'Editar' }] : [{ rotulo: 'Lançar nota' }]} />
      <Voltar href={volta}>{nota ? 'Voltar para a nota' : pedido ? 'Voltar para o pedido' : voltarParaInicio ? 'Voltar para o início' : 'Voltar para as notas'}</Voltar>
      <PageHeader
        icone="compras"
        cor={COR.compras}
        titulo={nota ? 'Editar nota' : pedido ? 'Lançar nota do pedido' : 'Lançar nota'}
        subtitulo={
          nota ? (
            `${contexto} · ${nota.rotulo} · ${nota.fornecedorNome}`
          ) : (
            // Decisão 522: o que a data decide no custo (a mais nova vale) mora no ponto "data"; sem ele, a frase no corpo. Decisão 523:
            // a frase não promete o custo novo para todo insumo (só vale onde a nota é a compra mais recente dele).
            <TextoComPonto ponto="data" comPonto={contexto} semPonto={`${contexto} · se esta for a compra mais recente do insumo, o custo dele passa a ser o dela`} />
          )
        }
      />
      {pedido && <Aviso titulo="Nota do pedido">As quantidades entram no estoque ao registrar os recebimentos físicos.</Aviso>}
      {lancada && <Aviso tom="ok" titulo="Nota lançada.">Você já pode lançar outra compra.</Aviso>}
      {opcoes.fornecedores.length === 0 && (
        <Aviso tom="alerta" titulo="Nenhum fornecedor cadastrado.">
          {novoFornecedor ? 'Cadastre quem vende antes de lançar a nota.' : 'Peça a quem cuida das compras para cadastrar quem vende; depois a nota entra.'}
        </Aviso>
      )}
      <FormNota
        key={pedido?.id ?? lancada?.chave}
        acao={acao}
        modo={nota ? 'editar' : 'lancar'}
        base={base}
        aqui={nota ? `${base}/${nota.id}/editar` : pedido ? `${base}/nova?pedido=${pedido.id}` : `${base}/nova`}
        cancelar={volta}
        opcoes={opcoes}
        inicial={inicial}
        pedidoId={pedido?.id}
        avulsa={!nota && voltarParaInicio}
        versao={nota?.versao}
        hoje={hoje}
        bloqueio={bloqueio}
        periodos={periodos}
        novoFornecedor={novoFornecedor}
        novoInsumo={novoInsumo}
      />
    </div>
  );
}

export function TelaFormFornecedor({
  fornecedor,
  base,
  contexto,
  acao,
  bloqueio,
  envio,
  volta,
}: {
  fornecedor?: FornecedorDetalhado;
  base: string;
  contexto: string;
  acao: AcaoDeCadastro;
  bloqueio: string | null;
  /** Novo: a chave deste envio (um UUID por abertura do formulário). */
  envio?: string;
  /** Novo: o caminho de volta JÁ VALIDADO, quando veio de "Fornecedor novo: cadastrar" numa nota. */
  volta?: string | null;
}) {
  const retorno = fornecedor ? `${base}/${fornecedor.id}` : volta ?? base;
  const inicial: ValoresDoFornecedor | undefined = fornecedor
    ? {
        nome: fornecedor.nome,
        razaoSocial: fornecedor.razaoSocial ?? '',
        documento: formatarDocumento(fornecedor.documento) ?? '',
        inscricaoEstadual: fornecedor.inscricaoEstadual ?? '',
        endereco: fornecedor.endereco ?? '',
        municipio: fornecedor.municipio ?? '',
        uf: fornecedor.uf ?? '',
        cep: formatarCep(fornecedor.cep) ?? '',
        email: fornecedor.email ?? '',
        whatsapp: formatarWhatsapp(fornecedor.whatsapp) ?? '',
        contatoComercial: fornecedor.contatoComercial ?? '',
        prazoPagamentoDias: fornecedor.prazoPagamentoDias === null ? '' : String(fornecedor.prazoPagamentoDias),
        semNotaFiscal: fornecedor.semNotaFiscal,
      }
    : undefined;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <TrilhaDaPagina itens={fornecedor ? [{ rotulo: fornecedor.nome, href: retorno }, { rotulo: 'Editar' }] : [{ rotulo: 'Novo fornecedor' }]} />
      <Voltar href={retorno}>{fornecedor ? `Voltar para ${fornecedor.nome}` : volta ? `Voltar para ${rotuloDaVolta(volta)}` : 'Voltar para os fornecedores'}</Voltar>
      <PageHeader
        icone="fornecedor"
        cor={COR.compras}
        titulo={fornecedor ? 'Editar fornecedor' : 'Novo fornecedor'}
        subtitulo={fornecedor ? `${contexto} · ${fornecedor.nome}` : `${contexto} · cadastro da rede, vale para todas as lojas`}
      />
      <FormFornecedor
        acao={acao}
        modo={fornecedor ? 'editar' : 'criar'}
        base={base}
        aqui={fornecedor ? `${base}/${fornecedor.id}/editar` : `${base}/novo`}
        cancelar={retorno}
        inicial={inicial}
        versao={fornecedor?.versao}
        bloqueio={bloqueio}
        envio={envio}
        volta={fornecedor ? null : volta}
        falta={fornecedor && fornecedor.situacaoCadastro === 'A_COMPLETAR' ? fornecedor.falta : []}
        contatoAntigo={fornecedor?.contato ?? null}
      />
    </div>
  );
}
