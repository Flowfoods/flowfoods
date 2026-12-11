/**
 * Hub "Áreas da Rede": a tela de entrada do ERP de um parceiro, a MESMA para a
 * pessoa do parceiro (/erp) e para o nível 1 dentro do parceiro
 * (/rodolfo/erp/<slug>). Recebe as áreas já filtradas pelo alcance de quem vê
 * (`modulosDoParceiro`): em uso, UM CARD POR ÁREA (nome, descrição e as abas
 * que a pessoa pode abrir, cada uma um link; área sem aba permitida nem chega aqui); as do catálogo
 * ainda sem tela, numa seção "Em breve" separada, depois das áreas e dos indicadores. O card nunca é uma ação ("Novo
 * insumo", "Lançar nota"): as ações moram no cabeçalho da aba e no ⌘K.
 *
 * Com uma loja escolhida, a Home analítica toma o lugar do hub: o catálogo "Em breve" continua no seletor de áreas do
 * menu e não empurra os indicadores.
 */

import type { ModuloNav } from '@/lib/erp/modulos';
import { COR } from '@/lib/erp/modulos';
import { ROTULO_DO_MODULO, type ModuloComLiberacao } from '@/lib/erp/liberacao';
import { PageHeader } from '../ui/cabecalho';
import { HubDeModulos } from '../ui/hub';
import { Aviso } from '../ui/superficies';
import { LINK_DE_TEXTO } from '../ui/estilos';
import { AJUDA_DE_USO_ERP } from '@/lib/constants';
import type { PainelDoDia } from '@/lib/erp/painel-do-dia';
import { PainelDoDiaNaTela } from './painel-do-dia';
import { HomeAnalitica } from './home-analitica';

export function HubDoParceiro({
  titulo,
  subtitulo,
  modulos,
  semAcesso,
  semModulo,
  painel,
}: {
  /** 24/10: indicadores e pendências do dia (só o que a permissão libera). */
  painel?: PainelDoDia;
  titulo: string;
  subtitulo: string;
  modulos: ModuloNav[];
  /** Chegou aqui vindo de uma tela fora do acesso (`?sem-acesso=1`). */
  semAcesso: boolean;
  /** Veio da tela de um módulo que depende de liberação para o parceiro. */
  semModulo?: ModuloComLiberacao;
}) {
  // B0.1: só o nível 1 recebe áreas marcadas; elas vão numa seção própria, porque não estão "em uso" no parceiro.
  const emUso = modulos.filter((m) => m.href && !m.naoLiberado);
  const naoLiberados = modulos.filter((m) => m.href && m.naoLiberado);
  const futuros = modulos.filter((m) => !m.href);
  const analitico = painel?.analitico;
  const lojaAnalitica = analitico?.tipo === 'loja' ? analitico : null;
  return (
    <div className="space-y-8">
      <PageHeader
        icone="inicio" cor={COR.inicio}
        titulo={lojaAnalitica ? 'Visão geral da operação' : titulo}
        subtitulo={lojaAnalitica && titulo !== 'Áreas da Rede' ? `${titulo} · ${subtitulo}` : subtitulo}
      />
      {semAcesso && (
        <Aviso tom="alerta" titulo="Essa tela não está no seu acesso.">
          Se precisar dela, fale com quem cuida da equipe.
        </Aviso>
      )}
      {semModulo && (
        <Aviso tom="alerta" titulo={`O módulo ${ROTULO_DO_MODULO[semModulo]} não está liberado para a sua rede.`}>
          Para usar,{' '}
          <a href={AJUDA_DE_USO_ERP.url} target="_blank" rel="noopener noreferrer" className={LINK_DE_TEXTO}>
            fale com a FlowFoods no WhatsApp
          </a>
          .
        </Aviso>
      )}
      {analitico?.tipo === 'rede' && <Aviso titulo="Detalhe analítico por loja">Selecione uma loja no topo para ver seus indicadores e sua evolução. Este resumo mantém a visão da rede.</Aviso>}
      {lojaAnalitica && painel ? <HomeAnalitica analitico={lojaAnalitica} painel={painel} /> : (
      <>
      {painel && <PainelDoDiaNaTela painel={painel} />}
      <HubDeModulos
        secoes={[
          {
            rotulo: 'Em uso',
            cartoes: emUso.map((m) => ({
              chave: m.chave,
              nome: m.nome,
              subtitulo: m.subtitulo,
              icone: m.icone,
              cor: m.cor,
              href: m.href,
              abas: m.grupos.flatMap((g) => g.itens.map((i) => ({ rotulo: i.rotulo, href: i.href }))),
            })),
          },
          {
            rotulo: 'Não liberados para este parceiro',
            descricao: 'Módulos que existem, mas ainda não foram liberados para este parceiro. Abra um deles para liberar.',
            cartoes: naoLiberados.map((m) => ({
              chave: m.chave,
              nome: m.nome,
              subtitulo: m.subtitulo,
              icone: m.icone,
              cor: m.cor,
              href: m.href,
              abas: m.grupos.flatMap((g) => g.itens.map((i) => ({ rotulo: i.rotulo, href: i.href }))),
              naoLiberado: true,
            })),
          },
          {
            rotulo: 'Em breve',
            // Três situações diferentes, três textos: fora do acesso e módulo não liberado têm o aviso deles lá em cima.
            descricao: 'Módulos do catálogo que ainda não estão disponíveis. Não é falta de acesso nem de liberação.',
            cartoes: futuros.map((m) => ({
              chave: m.chave,
              nome: m.nome,
              subtitulo: m.subtitulo,
              icone: m.icone,
              cor: m.cor,
              href: null,
              cadeado: m.cadeado,
            })),
          },
        ]}
      />
      </>
      )}
    </div>
  );
}
