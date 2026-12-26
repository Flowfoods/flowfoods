import type { ItemDaCaixaReviewTest } from '@/lib/integracoes/core/caixa-review-campos';
import { LINK_DE_TEXTO } from '@/components/erp/ui/estilos';
import { InstanteDaIntegracao } from './data-da-situacao';

const statusDaAvaliacao = {
  CREATED: 'Criada', NOT_REPLIED: 'Não respondida', REPLIED: 'Respondida', PUBLISHED: 'Publicada',
  INVALID: 'Inválida', DISCARDED: 'Descartada', UNKNOWN: 'Desconhecido',
} satisfies Record<NonNullable<ItemDaCaixaReviewTest['status']>, string>;
const visibilidadeDaAvaliacao = { PUBLIC: 'Pública', PRIVATE: 'Privada' };

export function LinkPoliticaAvaliacoes() {
  return <a href="https://portal.ifood.com.br/evaluation-policies" rel="noopener noreferrer" target="_blank"
    className={`${LINK_DE_TEXTO} inline-flex min-h-11 items-center`}>
    Política de Avaliações do iFood<span className="sr-only"> (abre em nova aba)</span>
  </a>;
}

function situacaoDoEnvio(item: ItemDaCaixaReviewTest) {
  if (item.status === 'PUBLISHED') return 'Avaliação já publicada. O iFood não aceita nova resposta.';
  if (item.temRespostaDaLoja) return 'Resposta já registrada. Não reenviar.';
  if (item.status === 'REPLIED') return 'O iFood indica uma resposta, mas o recibo não a confirma. Confira o detalhe antes de prosseguir.';
  if (item.status === 'INVALID' || item.status === 'DISCARDED' || item.status === 'UNKNOWN' || item.status === 'CREATED')
    return 'O iFood não aceita resposta neste estado.';
  if (item.nota === 5) return 'O iFood não aceita resposta para avaliações de cinco estrelas.';
  if (item.status == null || item.nota == null || item.temRespostaDaLoja == null)
    return 'O recibo não permite confirmar se a avaliação aceita resposta.';
  return 'Confira o estado e o prazo no iFood antes de responder.';
}

export function DadosDaAvaliacao({ item, mostrarVersao = false, envioDeTeste = false }: {
  item: ItemDaCaixaReviewTest; mostrarVersao?: boolean; envioDeTeste?: boolean;
}) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
    <div><dt className="text-xs text-suave">Data em Brasília</dt><dd><InstanteDaIntegracao valor={item.criadaEm} /></dd></div>
    <div><dt className="text-xs text-suave">Nota</dt><dd>{item.nota === null ? 'Sem nota informada' : `${item.nota} de 5`}</dd></div>
    <div><dt className="text-xs text-suave">Estado no iFood</dt><dd>{item.status ? statusDaAvaliacao[item.status] : 'Não informado'}</dd></div>
    <div><dt className="text-xs text-suave">Visibilidade</dt><dd>{item.visibilidade ? visibilidadeDaAvaliacao[item.visibilidade] : 'Não informada'}</dd></div>
    <div><dt className="text-xs text-suave">Resposta da loja</dt><dd>{item.temRespostaDaLoja == null
      ? 'Sem confirmação' : item.temRespostaDaLoja ? 'Com resposta' : 'Sem resposta'}</dd></div>
    {mostrarVersao && <div><dt className="text-xs text-suave">Versão da avaliação</dt><dd>{item.versao ?? 'Não informada'}</dd></div>}
    {mostrarVersao && <div className="col-span-full text-suave"><dt className="sr-only">Envio ao iFood</dt>
      <dd>{situacaoDoEnvio(item)} {envioDeTeste ? 'O envio pelo ERP vale somente para esta loja TEST.' : 'O envio pelo ERP está desativado.'}</dd></div>}
  </dl>;
}
