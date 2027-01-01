'use client';

import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { LinhaGrade } from '@/lib/erp/grade-cardapio-campos';
import { urlDaFoto } from './miniatura';

// Só a miniatura local validada e a rota privada da ficha. O imagePath
// comercial não chega ao navegador e nunca é usado como URL.
export function useFotoDaOferta(linha: LinhaGrade, base: string | null, compacta = false) {
  const [falhas, registrar] = useState<string[]>([]);
  const copia = linha.miniaturaComercial;
  const comercial = !!(base && !linha.pendente && !linha.fotoComercialPendente && copia &&
    /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(copia) && !falhas.includes(copia));
  const manual = base && linha.ficha?.foto && urlDaFoto(base + '/fichas', linha.ficha.id, linha.ficha.foto);
  const src = comercial ? copia : manual && !falhas.includes(manual) ? manual : null;
  const origem = comercial ? 'Foto comercial do iFood' : src ? 'Foto da ficha' : 'Sem foto';
  const pendente = !comercial && (linha.fotoComercialPendente || !!copia);
  const aviso = pendente ? (src ? 'Foto da ficha · ' : '') + 'Foto comercial pendente' : src ? origem : null;
  const imagem = src
    // eslint-disable-next-line @next/next/no-img-element -- miniatura WebP embutida ou foto privada do parceiro.
    ? <img src={src} loading="lazy" decoding="async" alt="" title={origem}
      className={compacta ? 'h-11 w-11 shrink-0 rounded-[7px] border border-linha object-cover' : undefined}
      onError={() => registrar(anteriores => [...anteriores, src])}/>
    : <ImageOff size={compacta ? 16 : 24} aria-label="Sem foto"/>;
  return { imagem, aviso, pendente, semFoto: !src };
}
