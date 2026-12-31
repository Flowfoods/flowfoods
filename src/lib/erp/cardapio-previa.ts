import { createHash } from 'node:crypto';
import type { Grade } from './grade-cardapio-campos';
import { htmlDiario } from './cardapio-diario-html';
import type { FonteDiaria } from './cardapio-diario';

// Não expandir o acesso para outras vitrines. Uma captura não comprova duração ou estoque.
export function previaDaVitrine(g: Grade, usuario: string, slug: string | null) {
  const vitrine = g.selecionada;
  const nome = g.vitrines.find(v => v.chave === vitrine)?.nome;
  if (!usuario || !nome || !vitrine || !/^[a-f0-9]{64}$/.test(vitrine) || !g.cobertura || !g.observadoEm ||
    (slug !== null && !/^[a-z0-9_-]+$/i.test(slug))) return null;
  const em = Date.parse(g.observadoEm);
  if (!Number.isFinite(em)) return null;
  const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(em);
  const linhas = g.linhas.filter(l => l.pausas.length);
  if (new Set(linhas.map(l => l.chave)).size !== linhas.length) return null;
  const chave = createHash('sha256').update(JSON.stringify([usuario, vitrine, slug])).digest('hex');
  const dados: FonteDiaria = {
    parceiroId: chave, dia, lojas: [{ parceiroId: chave, lojaId: vitrine, nome,
      cobertura: 'PARCIAL', observadoEm: g.observadoEm, pausas: linhas.map(l => ({
        nome: l.nome, ocorrenciaId: l.chave, motivo: 'Restrição no cadastro · ' + l.pausas.join(', '),
        tipo: l.grupo ? 'COMPLEMENTO' : 'ITEM', retorno: null, semInformacao: true, transicoes: null,
      })) }],
  };
  return { chave, nome, observadoEm: new Date(em).toISOString(), html: htmlDiario(dados, [vitrine], false, em, { vitrine, slug }) };
}
