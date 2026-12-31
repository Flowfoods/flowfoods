import { describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ALCANCE_FLOWFOODS } from '@/lib/erp/permissoes';
import { iniciarAgenda, avisoAntes } from '@/lib/erp/cardapio-disponibilidade';
import { abrirLaboratorio } from '@/lib/erp/agenda-cardapio-local';

describe('Agenda do laboratório', () => {
  it('retoma de disco, disputa apenas uma versão e não duplica caixa ou aviso', async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'ff-agenda-'));
    const op = { usuario: 'u', parceiro: 'empresa', loja: 'loja', vitrine: 'v', alcance: ALCANCE_FLOWFOODS };
    const agora = Date.parse('2026-12-30T12:00:00Z');
    const estado = iniciarAgenda(op, [{ chave: 'p', nome: 'Lanche', grupo: null, principal: null,
      categoria: 'Lanches', categoriaId: 'c', contexto: 'Padrão', ficha: null, financeiro: null,
      descricao: null, pausas: [], pendente: false }], agora);
    try {
      const banco = abrirLaboratorio(pasta);
      await banco.iniciar(estado, op);
      await banco.aplicar(0, op, agora, { tipo: 'PAUSAR', pedido: 'reposicao', chaves: ['p'], motivo: 'Teste',
        agendar: { consentiu: true, retorno: agora + 2 * avisoAntes, fuso: 'America/Sao_Paulo' } });
      const abrir = () => abrirLaboratorio(pasta);
      const tick = () => abrir().aplicar(1, op, agora + avisoAntes, { tipo: 'RELOGIO' });
      const tentativas = await Promise.allSettled([tick(), tick()]);
      expect(tentativas.filter(x => x.status === 'fulfilled')).toHaveLength(1);
      const salvo = await abrir().ler(op);
      expect(salvo.versao).toBe(2);
      expect(salvo.agenda.avisos).toHaveLength(1);
      const destino = 'Lanche · Padrão · Lanches · Vitrine v';
      expect(salvo.agenda.itens[0].destino).toBe(destino);
      expect(salvo.agenda.eventos[0].destino).toBe(destino);
      expect(salvo.agenda.avisos[0].notificacao.titulo).toContain(destino);
      expect(salvo.agenda.avisos[0].push.title).not.toContain('Lanche');
      expect(salvo.agenda.avisos[0].notificacao.href).toBe('/erp/fichas/disponibilidade?vitrine=v');
      await expect(abrir().ler({ ...op, loja: 'outra' })).rejects.toThrow();
      await expect(abrir().ler({ ...op, usuario: 'intruso' })).rejects.toThrow();
      await expect(abrir().iniciar(estado, op)).rejects.toThrow();
      await expect(tick()).rejects.toThrow();
      expect(await abrir().ler(op)).toEqual(salvo);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  });
});
