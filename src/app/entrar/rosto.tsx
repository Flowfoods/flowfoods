'use client';

/**
 * "Entrar com o rosto": o navegador pede ao aparelho (Face ID, reconhecimento
 * facial, digital) a chave guardada para este site. A imagem do rosto nunca
 * sai do aparelho; o servidor recebe só a assinatura do desafio.
 */

import { useEffect, useState } from 'react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { ScanFace } from 'lucide-react';
import { AREA_DO_ERP, destinoSeguro } from '@/lib/destino-seguro';
import { acaoEntrarComRosto, acaoOpcoesDoRosto } from './actions';

/** `manter` e `retorno` vêm do formulário de senha: valem igual para quem entra pelo rosto. */
export function EntrarComRosto({ manter = false, retorno = '', className = '' }: { manter?: boolean; retorno?: string; className?: string }) {
  const [suporta, setSuporta] = useState(false);
  const [esperando, setEsperando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    setSuporta(browserSupportsWebAuthn() && window.isSecureContext);
  }, []);

  if (!suporta) return null;

  async function entrar() {
    setEsperando(true);
    setErro('');
    try {
      const pedido = await acaoOpcoesDoRosto();
      if (!pedido.ok) {
        setErro(pedido.erro);
        setEsperando(false);
        return;
      }
      const resposta = await startAuthentication({ optionsJSON: pedido.opcoes });
      const r = await acaoEntrarComRosto(resposta, { manter, retorno: retorno || null });
      if (r.ok) {
        // Destino vem do servidor; mesmo assim, só dentro da área do ERP.
        window.location.assign(destinoSeguro(r.destino, window.location.origin, AREA_DO_ERP, '/erp'));
        return;
      }
      setErro(r.erro);
    } catch (e) {
      const nome = e instanceof Error ? e.name : '';
      setErro(
        nome === 'NotAllowedError' || nome === 'AbortError'
          ? 'Cancelado. Tente de novo ou entre com a senha.'
          : 'Não deu para entrar com o rosto. Use e-mail e senha.',
      );
    }
    setEsperando(false);
  }

  // Compacto, sem divisor: a referência do login unificado não tem o rosto, e ele só serve a quem já o ativou neste aparelho.
  return (
    <div className={`text-center ${className}`}>
      <button
        type="button"
        onClick={entrar}
        disabled={esperando}
        aria-describedby={erro ? undefined : 'rosto-dica'}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-botao px-4 text-[15px] font-semibold text-texto transition hover:bg-texto/5 disabled:cursor-wait disabled:opacity-60"
      >
        <ScanFace size={18} aria-hidden />
        {esperando ? 'Olhe para o aparelho…' : 'Entrar com o rosto'}
      </button>
      {erro ? (
        <p role="alert" className="mt-1 text-[13px] text-erro">
          {erro}
        </p>
      ) : (
        <p id="rosto-dica" className="text-[12px] leading-relaxed text-suave">
          Funciona no aparelho em que você ativou a entrada pelo rosto.
        </p>
      )}
    </div>
  );
}
