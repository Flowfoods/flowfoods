'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Pause, Play } from 'lucide-react';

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

/**
 * Qual vídeo toca, ou nenhum (fica o quadro parado do CSS). Movimento reduzido no aparelho e economia de dados (só os
 * navegadores que informam, hoje os do Chromium) desligam o vídeo; em pé vai o recorte vertical, deitado o largo.
 */
export function videoDoFundo(aparelho: { reduzido: boolean; economia: boolean; emPe: boolean }): string | null {
  if (aparelho.reduzido || aparelho.economia) return null;
  return aparelho.emPe ? FUNDO_DA_ENTRADA.retrato : FUNDO_DA_ENTRADA.paisagem;
}

/** O quadro parado do mesmo recorte: é o primeiro quadro do vídeo, então a troca não pisca. */
export function quadroDoVideo(video: string): string {
  return video === FUNDO_DA_ENTRADA.retrato ? FUNDO_DA_ENTRADA.quadroRetrato : FUNDO_DA_ENTRADA.quadroPaisagem;
}

/** Recusas que não se resolvem sozinhas: o aparelho não deixa tocar (economia de energia do iOS) ou não lê o vídeo. */
export function recusaDefinitiva(erro: unknown): boolean {
  const nome = typeof erro === 'object' && erro !== null ? (erro as { name?: unknown }).name : null;
  return nome === 'NotAllowedError' || nome === 'NotSupportedError';
}

/** O que o fundo precisa do `<video>`: o mudo, pausar e tocar. */
type Midia = { muted: boolean; pause: () => void; play: () => Promise<void> };

/**
 * Aplica a pausa da pessoa ao vídeo. Garante o mudo antes de tocar: o `muted` do React vira propriedade, não atributo, e o
 * iOS só toca sozinho vídeo mudo. Uma recusa definitiva chama `aoRecusar` (volta ao quadro); interrupção comum, não.
 */
export function tocarOuPausar(midia: Midia, pausado: boolean, aoRecusar: () => void): void {
  midia.muted = true;
  if (pausado) {
    midia.pause();
    return;
  }
  midia.play().catch((erro: unknown) => {
    if (recusaDefinitiva(erro)) aoRecusar();
  });
}

/**
 * O vídeo em si: mudo, em laço, sem controles, fora do Tab e do picture-in-picture. Mora dentro da caixa `aria-hidden` do
 * fundo (é cenário, não conteúdo). Pausado, não começa sozinho ao trocar de recorte.
 */
export function VideoDoFundo({ src, pausado, ref, aoFalhar }: {
  src: string;
  pausado: boolean;
  ref?: Ref<HTMLVideoElement>;
  aoFalhar?: () => void;
}) {
  return (
    <video
      ref={ref}
      onError={aoFalhar}
      className="ff-entrada-video"
      src={src}
      poster={quadroDoVideo(src)}
      autoPlay={!pausado}
      muted
      loop
      playsInline
      preload="auto"
      disablePictureInPicture
      disableRemotePlayback
      tabIndex={-1}
    />
  );
}

/** Um toque no botão inverte a pausa. */
export const alternarPausa = (pausado: boolean): boolean => !pausado;

type EstadoDoFundo = { tocando: boolean; pausado: boolean; alternar: () => void };
const Fundo = createContext<EstadoDoFundo>({ tocando: false, pausado: false, alternar: () => {} });

/**
 * Fundo da porta única (`/entrar`): a cozinha animada atrás da marca e do cartão, em tela cheia. Envolve a coluna da
 * página para que o botão de pausa (`PausaDoFundo`), que mora no fim da coluna, alcance o vídeo.
 *
 * O servidor desenha só a caixa: o quadro parado vem do CSS (`entrada.css`), então a página nunca espera o vídeo e, sem
 * JS, fica o quadro. No navegador, o vídeo entra por cima dele (o primeiro quadro é o mesmo: não pisca), a menos que o
 * aparelho peça movimento reduzido ou economia de dados. A orientação escolhe o recorte e girar o aparelho troca o vídeo.
 * Se o aparelho recusar tocar, volta ao quadro parado (sem botão de play do navegador por cima) e não tenta de novo ao
 * girar a tela: a recusa fica lembrada até a página recarregar.
 */
export function FundoDaEntrada({ children }: { children?: ReactNode }) {
  const [video, setVideo] = useState<string | null>(null);
  const [pausado, setPausado] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const recusou = useRef(false);

  useEffect(() => {
    const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
    const emPe = window.matchMedia('(orientation: portrait)');
    const economia = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    const escolher = () =>
      setVideo(recusou.current ? null : videoDoFundo({ reduzido: reduzido.matches, economia, emPe: emPe.matches }));
    escolher();
    reduzido.addEventListener('change', escolher);
    emPe.addEventListener('change', escolher);
    return () => {
      reduzido.removeEventListener('change', escolher);
      emPe.removeEventListener('change', escolher);
    };
  }, []);

  // A rede ou a decodificação pode falhar depois que play() já resolveu.
  // Nesse caso também fica só o quadro, sem botão até recarregar a página.
  const voltarAoQuadro = useCallback(() => {
    recusou.current = true;
    setVideo(null);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    tocarOuPausar(el, pausado, () => {
      // Uma recusa atrasada do vídeo anterior não deve derrubar o novo recorte.
      if (ref.current === el) voltarAoQuadro();
    });
  }, [video, pausado, voltarAoQuadro]);

  return (
    <Fundo.Provider value={{ tocando: video !== null, pausado, alternar: () => setPausado(alternarPausa) }}>
      <div aria-hidden className="ff-entrada-fundo">
        {video && <VideoDoFundo key={video} ref={ref} src={video} pausado={pausado} aoFalhar={voltarAoQuadro} />}
      </div>
      {children}
    </Fundo.Provider>
  );
}

/**
 * Pausar e retomar o fundo animado (WCAG 2.2.2: movimento automático de mais de 5 s precisa poder parar). O botão só existe
 * enquanto o vídeo toca ou está pausado; sem vídeo (servidor, movimento reduzido, economia de dados, recusa) não aparece.
 * O lugar dele, sim, vem do servidor: o botão entra sem empurrar a marca e o cartão (ver `entrada.css`).
 * Fica no fim da coluna, depois do suporte: é o último no Tab e nunca cobre o cartão. O nome diz o que o toque faz.
 */
export function PausaDoFundo() {
  const { tocando, pausado, alternar } = useContext(Fundo);
  return <div className="ff-entrada-pausa-lugar">{tocando && <BotaoDaPausa pausado={pausado} alternar={alternar} />}</div>;
}

export function BotaoDaPausa({ pausado, alternar }: { pausado: boolean; alternar: () => void }) {
  const Icone = pausado ? Play : Pause;
  return (
    <button type="button" onClick={alternar} className="ff-entrada-cena ff-entrada-pausa">
      <Icone size={16} aria-hidden />
      {pausado ? 'Retomar a animação do fundo' : 'Pausar a animação do fundo'}
    </button>
  );
}
