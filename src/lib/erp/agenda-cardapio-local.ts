/**
 * Ensaio local com um diretório privado por vitrine e destinatário.
 * A publicação de cada versão usa link exclusivo no mesmo volume. Quem
 * perder a disputa relê o estado antes de tentar uma nova decisão.
 */
import { link, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { simular, validarAcesso, type Agenda, type Operador, type Acao } from './cardapio-disponibilidade';

type Registro = { versao: number; usuario: string; agenda: Agenda };

export function abrirLaboratorio(pasta: string) {
  const raiz = resolve(pasta);
  if (process.env.NODE_ENV !== 'test' || dirname(raiz) !== resolve(tmpdir()) || !/^ff-agenda-[a-zA-Z0-9]+$/.test(basename(raiz))) {
    throw new Error('Disponível apenas para ensaios temporários.');
  }
  async function publicar(r: Registro) {
    const tmp = join(raiz, randomUUID() + '.tmp');
    await writeFile(tmp, JSON.stringify(r), { flag: 'wx', mode: 0o600, flush: true });
    try { await link(tmp, join(raiz, r.versao + '.json')); } finally { await unlink(tmp); }
    return r;
  }
  async function ler(op: Operador) {
    const arquivos = (await readdir(raiz)).filter(s => /^\d+\.json$/.test(s));
    const versao = arquivos.length - 1;
    const r: Registro = JSON.parse(await readFile(join(raiz, versao + '.json'), 'utf8'));
    if (r.usuario !== op.usuario || r.versao !== versao || r.agenda.remoto !== false) throw new Error('Agenda indisponível.');
    validarAcesso(r.agenda, op);
    return r;
  }
  return {
    ler,
    async iniciar(agenda: Agenda, op: Operador) {
      validarAcesso(agenda, op);
      if (agenda.remoto !== false || agenda.avisos.length || agenda.eventos.length) throw new Error('Use uma captura inicial.');
      return publicar({ versao: 0, usuario: op.usuario, agenda });
    },
    async aplicar(versao: number, op: Operador, agora: number, acao: Acao) {
      const atual = await ler(op);
      if (atual.versao !== versao) throw new Error('A agenda foi alterada. Atualize a leitura.');
      const agenda = simular(atual.agenda, op, agora, acao);
      return publicar({ versao: versao + 1, usuario: op.usuario, agenda });
    },
  };
}
