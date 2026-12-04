'use client';

import { useState } from 'react';
import { BotaoAcao } from '@/components/erp/ui/botoes';
import { abrirJanelaDeRecepcao } from './actions';

export function IniciarRecepcao({ slug, ofertaId, ultimaJanelaId }: {
  slug: string; ofertaId: string; ultimaJanelaId: string | null;
}) {
  const [receptorUnico, confirmar] = useState(false);
  return <div className="space-y-3">
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" checked={receptorUnico}
        onChange={evento => confirmar(evento.target.checked)} />
      Confirmei que o Barney será o único receptor de eventos desta loja durante o teste.
    </label>
    <BotaoAcao desabilitado={!receptorUnico} className="w-fit"
      acao={() => abrirJanelaDeRecepcao(slug, ofertaId, ultimaJanelaId, receptorUnico)}>
      Abrir janela de recepção TEST
    </BotaoAcao>
  </div>;
}
