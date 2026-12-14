'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Arquivos do fundo, em `public/entrada/` (fora de /entrar, que passa pelo middleware). Saíram do vídeo de abertura aprovado
 * por Rodolfo em 14/12/2026 (decisão 552): o original traz a tela de login gravada no meio (marca, cartão e um e-mail
 * digitado), então aqui ficam só as faixas da cozinha, sem som, em laço de 9 s com a emenda esmaecida.
 * - `paisagem` (1760 × 1080): as duas laterais da cozinha, com o corredor escuro no centro, onde ficam a marca e o cartão;
 * - `retrato` (600 × 1080): a lateral direita (braço robótico e fogão), para o celular e o tablet em pé;
 * - `quadro*`: o primeiro quadro de cada um, o fundo parado (sem JS, movimento reduzido, economia de dados, antes do vídeo).
 */
export const FUNDO_DA_ENTRADA = {
  paisagem: '/entrada/cozinha-paisagem.mp4',
  retrato: '/entrada/cozinha-retrato.mp4',
  quadroPaisagem: '/entrada/cozinha-paisagem.webp',
  quadroRetrato: '/entrada/cozinha-retrato.webp',
} as const;

type ConexaoComEconomia = { connection?: { saveData?: boolean } };

/**
 * Fundo da porta única (`/entrar`): a cozinha animada atrás da marca e do cartão, em tela cheia.
 *
 * O servidor desenha só a caixa: o quadro parado vem do CSS (`entrada.css`), então a página nunca espera o vídeo e,
 * sem JS, fica o quadro. No navegador, o vídeo entra por cima dele (o primeiro quadro é o mesmo: não pisca), a menos que
 * o aparelho peça movimento reduzido ou economia de dados. A orientação escolhe o recorte e girar o aparelho troca o
 * vídeo. Mudo, sem controles, fora da leitura de tela, do Tab e do picture-in-picture: é cenário, não conteúdo.
 */
export function FundoDaEntrada() {
  const [video, setVideo] = useState<string | null>(null);
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
    const emPe = window.matchMedia('(orientation: portrait)');
    const economia = (navigator as Navigator & ConexaoComEconomia).connection?.saveData === true;
    const escolher = () =>
      setVideo(reduzido.matches || economia ? null : emPe.matches ? FUNDO_DA_ENTRADA.retrato : FUNDO_DA_ENTRADA.paisagem);
    escolher();
    reduzido.addEventListener('change', escolher);
    emPe.addEventListener('change', escolher);
    return () => {
      reduzido.removeEventListener('change', escolher);
      emPe.removeEventListener('change', escolher);
    };
  }, []);

  // O `muted` do React vira propriedade, não atributo: garante o mudo antes de tocar (o iOS só toca sozinho vídeo mudo).
  // Se o aparelho recusar (modo de economia de energia), fica o quadro parado.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = true;
    el.play().catch(() => {});
  }, [video]);

  return (
    <div aria-hidden className="ff-entrada-fundo">
      {video && (
        <video
          key={video}
          ref={ref}
          className="ff-entrada-video"
          src={video}
          poster={video === FUNDO_DA_ENTRADA.retrato ? FUNDO_DA_ENTRADA.quadroRetrato : FUNDO_DA_ENTRADA.quadroPaisagem}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          tabIndex={-1}
        />
      )}
    </div>
  );
}
