import type { ItemDaCaixaReviewTest } from '@/lib/integracoes/core/caixa-review-campos';
import { InstanteDaIntegracao } from './data-da-situacao';

const statusDaAvaliacao = { CREATED: 'Criada', NOT_REPLIED: 'Não respondida', REPLIED: 'Respondida', PUBLISHED: 'Publicada' };
const visibilidadeDaAvaliacao = { PUBLIC: 'Pública', PRIVATE: 'Privada' };

export function DadosDaAvaliacao({ item, mostrarVersao = false }: { item: ItemDaCaixaReviewTest; mostrarVersao?: boolean }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
    <div><dt className="text-xs text-suave">Data em Brasília</dt><dd><InstanteDaIntegracao valor={item.criadaEm} /></dd></div>
    <div><dt className="text-xs text-suave">Nota</dt><dd>{item.nota === null ? 'Sem nota informada' : `${item.nota} de 5`}</dd></div>
    <div><dt className="text-xs text-suave">Estado no iFood</dt><dd>{item.status ? statusDaAvaliacao[item.status] : 'Não informado'}</dd></div>
    <div><dt className="text-xs text-suave">Visibilidade</dt><dd>{item.visibilidade ? visibilidadeDaAvaliacao[item.visibilidade] : 'Não informada'}</dd></div>
    <div><dt className="text-xs text-suave">Resposta da loja</dt><dd>{item.temRespostaDaLoja == null
      ? 'Sem confirmação' : item.temRespostaDaLoja ? 'Com resposta' : 'Sem resposta'}</dd></div>
    {mostrarVersao && <div><dt className="text-xs text-suave">Versão da avaliação</dt><dd>{item.versao ?? 'Não informada'}</dd></div>}
  </dl>;
}
