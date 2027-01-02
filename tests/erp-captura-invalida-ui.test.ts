import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GradeIntegrada } from '@/components/erp/telas/fichas/grade-integrada';
import { Disponibilidade } from '@/components/erp/telas/fichas/disponibilidade';
import { OfertaPreco } from '@/components/erp/telas/fichas/oferta-preco';
import type { Grade } from '@/lib/erp/grade-cardapio-campos';

// Renderizar também os filtros de troca de vitrine, normalmente fechados no HTML inicial.
vi.mock('@/components/erp/ui/Dialogo', async original => {
  const { Dialogo } = await original<typeof import('@/components/erp/ui/Dialogo')>();
  return { Dialogo: (props: ComponentProps<typeof Dialogo>) => createElement(Dialogo, {
    ...props, aberto: props.id === 'gi-filtros' || props.id === 'disp-filtro' || props.aberto,
  }) };
});

const semLeitura: Grade = {
  vitrines: [{ chave: 'v1', nome: 'Centro' }, { chave: 'v2', nome: 'Sul' }],
  selecionada: 'v1', observadoEm: null, cobertura: null, linhas: [],
};
const vazia: Grade = { ...semLeitura, observadoEm: '2027-01-02T12:00:00.000Z', cobertura: 'itensEComplementos' };
const rejeitada: Grade = { ...semLeitura, capturaRejeitada: true };
function telas(dados: Grade, base = '/erp', pendencia: string | null = null) {
  const props = { dados, base, parceiro: 'Exemplo' };
  return [
    renderToStaticMarkup(createElement(GradeIntegrada, props)),
    renderToStaticMarkup(createElement(Disponibilidade, { ...props, resumo: 'Prévia do dia' })),
    renderToStaticMarkup(createElement(OfertaPreco, { base: base + '/fichas',
      dados: { grade: dados, linha: dados.linhas[0] ?? null, simulacao: null, pendencia } })),
  ];
}

describe('Captura indisponível no Cardápio', () => {
  it.each(['/erp', '/rodolfo/erp/exemplo'])('exibe um alerta recuperável e permite mudar a vitrine em %s', base => {
    for (const html of telas(rejeitada, base)) {
      expect(html.match(/role="alert"/g)).toHaveLength(1);
      expect(html.match(/Captura indisponível/g)).toHaveLength(1);
      expect(html).toContain('Não foi possível validar o cardápio salvo para esta vitrine.');
      expect(html).toContain('Recarregue a página ou escolha outra vitrine.');
      expect(html).toContain('Loja e vitrine');
      expect(html).toMatch(/<select[^>]*name="vitrine"/);
      expect(html).toMatch(/<option value="v2">(?:2 · )?Sul<\/option>/);
      expect(html).toMatch(/>Aplicar<\/button>|>Consultar vitrine<\/button>/);
      expect(html).not.toMatch(/Aguardando leitura|Ainda não há|Nenhum item|Nenhum resultado|Prévia do dia/);
      expect(html).not.toMatch(/>0<|0 de 0|Oferta \(0\)|<time\b|Brasília|R\$|<img\b|type="search"/);
      expect(html).not.toMatch(/Criar ficha|Vincular ficha|Pausar|Reativar|Simular preço|Consultar oferta|Conferir em lote/);
    }
  });

  it('distingue leitura pendente de captura válida vazia nas três telas', () => {
    const aguardando = telas(semLeitura, '/erp', 'Ainda não há captura disponível para esta vitrine.');
    const semItens = telas(vazia, '/erp', 'Confira a identificação da oferta no Cardápio integrado.');
    for (const html of aguardando) {
      expect(html).toMatch(/Aguardando leitura|Ainda não há/);
      expect(html).not.toMatch(/Captura indisponível|Nenhum item nesta/);
    }
    for (const html of semItens) {
      expect(html).toMatch(/Nenhum item nesta (captura|leitura)/);
      expect(html).not.toMatch(/Captura indisponível|Aguardando leitura|Ainda não há|Confira a identificação/);
    }
  });

  it('a rejeição prevalece sobre qualquer dado residual da visualização anterior', () => {
    const dados: Grade = { ...vazia, capturaRejeitada: true, totalVitrinesLoja: 4, linhas: [{
      nome: 'Oferta residual', chave: 'chave-privada', categoriaId: 'categoria-privada', categoria: 'Itens anteriores',
      contexto: 'Padrão', principal: null, grupo: null, pausas: [], pendente: false, descricao: null,
      ficha: { id: 'ficha-privada', nome: 'Receita residual', foto: 'foto-privada' },
      financeiro: { preco: 12, faixa: 'favoravel', cmv: '24%' },
    }] };
    for (const html of telas(dados, '/erp', 'Pendência residual')) {
      expect(html).toContain('Captura indisponível');
      expect(html).not.toMatch(/residual|privada|Itens anteriores|1 de 4|2027|Brasília|<time\b|<img\b|R\$|24%|Buscar produto/);
    }
  });
});
