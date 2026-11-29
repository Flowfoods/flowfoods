'use client';

import { useRef, useState, useTransition } from 'react';
import { Dialogo } from '@/components/erp/ui/Dialogo';
import { MensagemDeResposta, type RespostaDeAcao } from '@/components/erp/ui/botoes';
import { classeDeBotao } from '@/components/erp/ui/estilos';

export function ConfirmacaoDeAcesso({ parceiro, liberar, acao }: {
  parceiro: string; liberar: boolean; acao: () => Promise<RespostaDeAcao>;
}) {
  const acionador = useRef<HTMLButtonElement>(null);
  const [confirmacao, setConfirmacao] = useState<{ liberar: boolean; acao: () => Promise<RespostaDeAcao> } | null>(null);
  const [pendente, iniciar] = useTransition();
  const [resposta, setResposta] = useState<RespostaDeAcao | null>(null);
  const rotulo = liberar ? 'Liberar consulta' : 'Bloquear consulta';

  function confirmar() {
    if (!confirmacao) return;
    setConfirmacao(null);
    iniciar(async () => {
      try {
        setResposta(await confirmacao.acao());
      } catch {
        setResposta({ ok: false, mensagem: 'Não foi possível confirmar a alteração. Confira o acesso atual antes de tentar novamente.' });
      }
    });
  }

  return <>
    <button type="button" ref={acionador} aria-haspopup="dialog" aria-disabled={pendente} aria-busy={pendente}
      className={classeDeBotao('secundario', 'w-full')} onClick={() => {
        if (!pendente) {
          setResposta(null);
          setConfirmacao({ liberar, acao });
        }
      }}>
      {pendente ? 'Salvando…' : rotulo}
    </button>
    <MensagemDeResposta resposta={resposta} className="mt-2" />
    <Dialogo aberto={!!confirmacao} aoFechar={() => setConfirmacao(null)} voltarPara={acionador} focoNoTitulo sheet
      titulo={confirmacao?.liberar ? 'Liberar consulta da cozinha?' : 'Bloquear consulta da cozinha?'}>
      <div className="space-y-4 p-5">
        <p className="text-sm">As pessoas com permissão para a cozinha em <strong>{parceiro}</strong>
          {confirmacao?.liberar ? ' poderão consultar os pedidos das suas lojas.' : ' perderão o acesso à fila de pedidos das suas lojas.'}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={classeDeBotao('secundario')} onClick={() => setConfirmacao(null)}>Cancelar</button>
          <button type="button" className={classeDeBotao('primario')} onClick={confirmar}>
            {confirmacao?.liberar ? 'Confirmar liberação' : 'Confirmar bloqueio'}
          </button>
        </div>
      </div>
    </Dialogo>
  </>;
}
