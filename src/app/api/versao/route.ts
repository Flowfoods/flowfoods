/**
 * GET /api/versao (ENG-IA, decisão 550): a impressão do código que esta imagem serve. Pública e sem dado de ninguém: é
 * um resumo dos arquivos do repositório (público), sem commit, segredo, banco ou ambiente. O CI a confere depois de
 * cada deploy; ninguém mais precisa dela.
 *
 * O arquivo nasce no build e não muda enquanto o container vive: lido uma vez por processo.
 */
import { NextResponse } from 'next/server';
import { lerVersaoServida, type VersaoServida } from '@/lib/versao-servida';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

let lida: Promise<VersaoServida> | undefined;

export async function GET() {
  lida ??= lerVersaoServida(process.cwd());
  return NextResponse.json(await lida, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
