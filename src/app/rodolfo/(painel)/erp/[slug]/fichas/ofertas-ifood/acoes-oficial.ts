'use server';

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { revalidatePath } from 'next/cache';
import { exigirParceiro, exigirPermissao } from '@/lib/erp/contexto';
import { tipoPelosBytes } from '@/lib/erp/foto';
import { solicitarGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { modeloOficial } from '@/lib/integracoes/ifood/catalog-oficial-plano';

const fotos = {
  sanduiche: '1bab66ed6622f804f2acd305bfa2e27c1858cb45d9e970259bbe2ea9d3e1b6c2',
  queijo: '67f978b14ec64bf9777f2a8ffe5b135fa2ea317faf6121117eb0c955f15ad780',
  tomate: 'f4baf46c59043fe22e1d7efee6280fdcc8aad06efc971008a737f5e71ca86fcf',
  especial: 'a6e54cbef8645bd8333c9f11c21187818530d3703d371e6b9f32acb3f38af8d7',
  assado: '12ef970a897d27e20c384618b1da9856dd437a3dde9f150f9b88274982423ab5',
} as const;

async function fotoFicticia(nome: keyof typeof fotos) {
  const bytes = await readFile(join(process.cwd(), 'public', 'catalogo-test', nome + '.jpg'));
  if (bytes.length > 240 * 1024 || tipoPelosBytes(bytes) !== 'jpg' ||
      createHash('sha256').update(bytes).digest('hex') !== fotos[nome]) throw new Error('Foto inválida.');
  return 'data:image/jpeg;base64,' + bytes.toString('base64');
}

// Cada operação tem exatamente uma entrada. Os caminhos, preços e bytes não vêm do formulário.
async function prepararEntrada(etapa: number) {
  switch (etapa) {
    case 10: return { foto: await fotoFicticia('sanduiche') };
    case 11: return { foto: await fotoFicticia('queijo'), segundaFoto: await fotoFicticia('tomate') };
    case 12: return { foto: await fotoFicticia('especial') };
    case 13: return { foto: await fotoFicticia('assado') };
    case 14: return { centavos: modeloOficial.novoPrecoItem };
    case 15: return { centavos: modeloOficial.novoPrecoSegunda };
    case 9: case 16: case 17: return {};
    default: return null;
  }
}

export type ModoOficial = 'enviar' | 'conferir' | 'retomar';

export async function solicitarEtapaOficial(slug: string, ofertaId: string, etapa: number, modo: ModoOficial, dados: FormData) {
  const ctx = await exigirParceiro(slug);
  exigirPermissao(ctx, 'fichas.ver');
  exigirPermissao(ctx, 'fichas.editar');
  exigirPermissao(ctx, 'precos.editar');
  exigirPermissao(ctx, 'integracao.ver');

  if (!(dados instanceof FormData) || !Number.isInteger(etapa) || etapa < 9 || etapa > 17 ||
      (modo !== 'enviar' && modo !== 'conferir' && modo !== 'retomar') || (modo === 'retomar' && etapa < 14) ||
      Array.from(dados.keys()).length !== 1 || dados.get('confirmado') !== `${modo}-${etapa}`) {
    return { ok: false, mensagem: 'Confira a operação e a autorização para o catálogo de teste.' };
  }

  // A autorização de uma aba anterior nunca é convertida em retomada.
  const entrada = modo === 'conferir' ? { conferir: true } : modo === 'retomar' ? { retomar: true }
    : await prepararEntrada(etapa).catch(() => null);
  if (!entrada) return { ok: false, mensagem: 'A foto do teste não está disponível. Nada foi enviado ao iFood.' };
  try {
    const resposta = await solicitarGestaoCatalogTeste(ctx, ofertaId, etapa, entrada, true);
    revalidatePath(`/rodolfo/erp/${encodeURIComponent(ctx.parceiro.slug)}/fichas/ofertas-ifood`);
    return { ok: resposta.ok, mensagem: resposta.mensagem };
  } catch {
    return { ok: false, mensagem: 'Solicitação sem confirmação. Atualize o andamento e confira o recibo antes de continuar.' };
  }
}
