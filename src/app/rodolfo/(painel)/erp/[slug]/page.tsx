/**
 * ERP — um Parceiro Flow visto pelo nível 1: o MESMO hub "Áreas da Rede" da
 * pessoa do parceiro, com o alcance do nível 1 (tudo) e as telas sob
 * /rodolfo/erp/<slug>. O parceiro vem de `exigirParceiro` (sessão + slug); a
 * URL só escolhe, o portão isola.
 */

import { exigirParceiro, visaoDaRequisicao } from '@/lib/erp/contexto';
import { modulosDoParceiro } from '@/lib/erp/modulos';
import { TODOS_OS_MODULOS_COM_LIBERACAO, modulosLiberados, modulosNaoLiberados } from '@/lib/erp/liberacao';
import { STATUS_DO_PARCEIRO } from '@/lib/erp/parceiros';
import { HubDoParceiro } from '@/components/erp/telas/hub-do-parceiro';
import { painelDoDia } from '@/lib/erp/painel-do-dia';
import { rotuloDaVisao } from '@/lib/erp/visao';

export const dynamic = 'force-dynamic';

export default async function HubDoParceiroNoNivel1(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const { parceiro, alcance, cliente } = await exigirParceiro(params.slug);
  const { visao } = await visaoDaRequisicao({ parceiro, alcance });
  const [painel, liberados] = await Promise.all([
    painelDoDia(cliente, alcance, `/rodolfo/erp/${parceiro.slug}`, undefined, visao),
    // Se a leitura falhar, o hub abre sem a marca (como o menu): falta de dado não vira estado nem página de erro.
    // O aviso vai ao log sem a mensagem do erro, só o tipo, como no layout do Barney.
    modulosLiberados(cliente).catch((erro: unknown) => {
      console.warn('B0.1 · início do parceiro no Barney sem a marca de liberação:', erro instanceof Error ? erro.name : 'erro');
      return null;
    }),
  ]);
  return (
    <HubDoParceiro
      titulo={parceiro.nome}
      subtitulo={`Parceiro Flow · ${STATUS_DO_PARCEIRO[parceiro.status].rotulo} · ${rotuloDaVisao(visao)} · visto pelo nível 1`}
      // B0.1: o nível 1 vê as áreas de todos os módulos (é quem libera); as que não estão liberadas aqui levam o selo.
      modulos={modulosDoParceiro(alcance, `/rodolfo/erp/${parceiro.slug}`, TODOS_OS_MODULOS_COM_LIBERACAO, liberados ? new Set(modulosNaoLiberados(liberados)) : undefined)}
      semAcesso={false}
      painel={painel}
    />
  );
}
