'use client';

import { useActionState, useState } from 'react';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { useInteracaoPronta } from '@/components/erp/ui/use-interacao-pronta';
import type { AlvoCasoReview, PainelCasoReview } from '@/lib/integracoes/core/caso-review-test';
import { LIMITES_DA_RESPOSTA_REVIEW as ifood, tamanhoDaRespostaReview } from '@/lib/integracoes/ifood/review-texto';
import { abrirCaso, aprovarRascunho, salvarRascunho } from './actions';

type Props = { slug: string; alvo: AlvoCasoReview };

export function FormAbrirCaso({ slug, alvo }: Props) {
  const [aviso, acao, pendente] = useActionState(abrirCaso.bind(null, slug, alvo), '');
  return <form action={acao} className="mt-3 space-y-2">
    <button type="submit" disabled={pendente} className={classeDeBotao('primario')}>Abrir caso e criar rascunho</button>
    {aviso && <p role="status" className="text-sm">{aviso}</p>}
  </form>;
}

export function FormRevisarCaso({ slug, alvo, rascunho, limite, envioDeTeste }: Props & {
  rascunho: NonNullable<PainelCasoReview['caso']>['rascunho']; limite: number; envioDeTeste: boolean;
}) {
  const pronta = useInteracaoPronta();
  const [texto, setTexto] = useState(rascunho.texto);
  const [avisoEditar, editar, editando] = useActionState(salvarRascunho.bind(null, slug, alvo, rascunho.revisao), '');
  const [avisoAprovar, aprovar, aprovando] = useActionState(aprovarRascunho.bind(null, slug, alvo, rascunho.revisao), '');
  const alterado = texto !== rascunho.texto;
  const tamanho = tamanhoDaRespostaReview(texto);
  return <fieldset disabled={!pronta} aria-label="Edição e revisão do rascunho" className="mt-3 min-w-0 space-y-4">
    {!pronta && <p role="status" className="text-sm text-suave">Preparando o editor…</p>}
    <form action={editar} className="space-y-2">
      <Campo id="rascunho-caso" rotulo="Rascunho de resposta">
        <textarea id="rascunho-caso" name="texto" required rows={4} value={texto} maxLength={10000} disabled={editando || aprovando}
          aria-describedby={envioDeTeste ? 'limite-rascunho limite-ifood' : 'limite-rascunho'} onChange={event => setTexto(event.target.value)} className={CAMPO} />
      </Campo>
      <p id="limite-rascunho" className="text-xs text-suave">Para novas versões, a política vigente prevê até {limite} caracteres para aprovação.</p>
      {envioDeTeste && <p id="limite-ifood" className={`text-xs ${tamanho.valida ? 'text-suave' : 'text-atencao'}`}>
        {tamanho.caracteres} caracteres. O iFood aceita de {ifood.minimo} a {ifood.maximo}.{!tamanho.valida && ' Este texto não pode ser enviado.'}</p>}
      <button type="submit" disabled={(!alterado && rascunho.fatosAtuais) || !texto.trim() || editando || aprovando}
        className={classeDeBotao('secundario')}>Salvar nova versão</button>
      {avisoEditar && <p role="status" className="text-sm">{avisoEditar}</p>}
    </form>
    {rascunho.estado === 'RASCUNHO' && rascunho.fatosAtuais && <form action={aprovar} className="space-y-2">
      <button type="submit" disabled={alterado || editando || aprovando}
        className={classeDeBotao('primario')}>Aprovar revisão interna</button>
      {alterado && <p className="text-sm text-suave">Salve a alteração antes de aprovar a versão.</p>}
      {avisoAprovar && <p role="status" className="text-sm">{avisoAprovar}</p>}
    </form>}
  </fieldset>;
}
