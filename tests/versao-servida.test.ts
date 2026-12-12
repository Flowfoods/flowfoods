// Decisão 550 (ENG-IA): o site serve a impressão do código gravada no build, só com campos conhecidos.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/versao/route';
import { ARQUIVO_DA_IMPRESSAO, lerVersaoServida, versaoDoConteudo } from '@/lib/versao-servida';

const pastas: string[] = [];
function pasta(arquivos: Record<string, string>) {
  const p = mkdtempSync(join(tmpdir(), 'versao-'));
  pastas.push(p);
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(p, caminho, '..'), { recursive: true });
    writeFileSync(join(p, caminho), conteudo);
  }
  return p;
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

const BOA = { impressao: `v1:${'a'.repeat(64)}`, arquivos: 12, partes: { src: 'b'.repeat(12), '(arquivos da raiz)': 'c'.repeat(12) } };

describe('versão servida', () => {
  it('aceita exatamente o que o script do build grava', () => {
    const contexto = pasta({ 'package.json': '{}', 'src/a.ts': 'export {};\n', 'public/x.svg': '<svg/>' });
    const gravado = execFileSync(process.execPath, [join(process.cwd(), 'scripts/impressao-do-codigo.mjs'), '--json', contexto], { encoding: 'utf8' });
    const lida = versaoDoConteudo(gravado);
    expect(lida).toEqual(JSON.parse(gravado));
    expect(lida.impressao).toMatch(/^v1:[0-9a-f]{64}$/);
  });

  it('devolve só os campos conhecidos', () => {
    expect(versaoDoConteudo(JSON.stringify({ ...BOA, segredo: 'x', ambiente: { DATABASE_URL: 'y' } }))).toEqual(BOA);
  });

  it('diz por que não há impressão e não repete o que leu', () => {
    expect(versaoDoConteudo('{"impressao":"indisponivel"}')).toEqual({ impressao: null, motivo: 'indisponivel' });
    for (const ruim of [
      'não é json', '[]', 'null', JSON.stringify({ ...BOA, impressao: 'v1:curta' }), JSON.stringify({ ...BOA, arquivos: -1 }),
      JSON.stringify({ ...BOA, partes: { '<script>': 'b'.repeat(12) } }), JSON.stringify({ ...BOA, partes: { src: '<b>' } }),
      JSON.stringify({ ...BOA, partes: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`p${i}`, 'b'.repeat(12)])) }),
    ]) {
      expect(versaoDoConteudo(ruim), ruim).toEqual({ impressao: null, motivo: 'invalida' });
    }
  });

  it('sem o arquivo (desenvolvimento, imagem antiga): ausente', async () => {
    expect(await lerVersaoServida(pasta({}))).toEqual({ impressao: null, motivo: 'ausente' });
    const comArquivo = pasta({ [ARQUIVO_DA_IMPRESSAO]: JSON.stringify(BOA) });
    expect(await lerVersaoServida(comArquivo)).toEqual(BOA);
  });

  it('GET /api/versao responde JSON sem cache e fora dos buscadores', async () => {
    const resposta = await GET();
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('cache-control')).toBe('no-store');
    expect(resposta.headers.get('x-robots-tag')).toBe('noindex');
    // No repositório não há imagem: a pasta do processo não tem o arquivo gravado no build.
    expect(await resposta.json()).toEqual({ impressao: null, motivo: 'ausente' });
  });

  it('GET /api/versao devolve só os campos conhecidos do arquivo gravado na imagem, nunca o arquivo cru', async () => {
    const imagem = pasta({ [ARQUIVO_DA_IMPRESSAO]: JSON.stringify({ ...BOA, segredo: 'x', ambiente: { DATABASE_URL: 'y' } }) });
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(imagem);
    vi.resetModules();
    try {
      const { GET: getDaImagem } = await import('@/app/api/versao/route');
      const resposta = await getDaImagem();
      expect(resposta.status).toBe(200);
      expect(await resposta.text()).toBe(JSON.stringify(BOA));
    } finally {
      cwd.mockRestore();
    }
  });
});
