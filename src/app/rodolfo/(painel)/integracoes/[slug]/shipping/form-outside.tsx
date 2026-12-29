'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { pedirEtapaOutsideTest } from './actions';

type Etapa = { cenario: string; acao: 'COTAR' | 'CRIAR'; anterior: string };
type Origem = { slug: string; lojaId: string; merchantFinal: string };

function ConfirmarEtapa({ origem, etapa, selecionado, selecionar }: {
  origem: Origem; etapa: Etapa; selecionado: string | null; selecionar: (opcao: string | null) => void;
}) {
  const { cenario, acao, anterior } = etapa;
  const chave = `${acao}-${cenario}`;
  const marcado = selecionado === chave;
  const [aviso, solicitar, enviando] = useActionState(
    pedirEtapaOutsideTest.bind(null, origem.slug, origem.lojaId, cenario, acao, anterior), '',
  );
  if (aviso) return <p role="status">{aviso} Atualize os recibos antes de continuar.</p>;
  const criar = acao === 'CRIAR';
  return <form action={solicitar} aria-label={`${criar ? 'Criar pedido' : 'Cotar frete'} TEST · cenário ${cenario}`} className="space-y-2">
    <label className="flex min-h-11 items-start gap-2">
      <input type="checkbox" name="confirmado" value={chave} required checked={marcado} className={MARCAR}
        disabled={enviando || (selecionado !== null && !marcado)} onChange={e => selecionar(e.target.checked ? chave : null)} />
      <span>{criar
        ? `Conferi o destino e o frete, iniciei a gravação e autorizo um único pedido fictício no iFood TEST para o cenário ${cenario} (loja final ${origem.merchantFinal}).`
        : `Autorizo apenas a cotação do cenário ${cenario} na loja TEST final ${origem.merchantFinal}.`}</span>
    </label>
    <button type="submit" disabled={!marcado || enviando} className={classeDeBotao(criar ? 'primario' : 'secundario')}>
      {enviando ? 'Solicitando…' : criar ? `Criar pedido TEST · ${cenario}` : `Cotar frete TEST · ${cenario}`}
    </button>
  </form>;
}

export function EtapasOutside({ origem, linhas }: {
  origem: Origem; linhas: { cenario: string; recibo: ReactNode; etapa: Etapa | null }[];
}) {
  const [selecionado, selecionar] = useState<string | null>(null);
  return <div className="divide-y divide-linha">
    {linhas.map(({ cenario, recibo, etapa }) => <section aria-label={`Cenário ${cenario}`}
      key={cenario} className="space-y-3 py-4 last:pb-0">
      {recibo}
      {etapa && <ConfirmarEtapa origem={origem} etapa={etapa} selecionado={selecionado} selecionar={selecionar} />}
    </section>)}
  </div>;
}
