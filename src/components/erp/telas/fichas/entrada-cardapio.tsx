import Link from 'next/link';
import { COR } from '@/lib/erp/modulos';
import { PageHeader } from '../../ui/cabecalho';
import { classeDeBotao } from '../../ui/estilos';
import { Painel, Vazio } from '../../ui/superficies';

const entradas = {
  integrado: {
    nome: 'Cardápio integrado',
    titulo: 'As ofertas ainda não estão disponíveis nesta tela.',
    descricao: 'A consulta por vitrine depende da leitura do catálogo. Você pode conferir as receitas já cadastradas em Fichas técnicas.',
  },
  disponibilidade: {
    nome: 'Disponibilidade',
    titulo: 'Consulte a última leitura de cada vitrine.',
    descricao: 'O estado observado pode ter mudado desde a leitura. A pausa e a reativação pelo ERP estão desativadas.',
  },
  engenharia: {
    nome: 'Engenharia de cardápio',
    titulo: 'Vendas por produto pendentes',
    descricao: 'A matriz precisa das vendas de cada item e do custo da receita na data da venda. O total da loja não permite calcular esses indicadores.',
  },
} as const;

export function EntradaCardapio({ tela, base, parceiro }: {
  tela: keyof typeof entradas;
  base: string;
  parceiro: string;
}) {
  const entrada = entradas[tela];
  const pausas = tela === 'disponibilidade' && base === '/erp';
  return (
    <>
      <PageHeader titulo={entrada.nome} icone="fichas" cor={COR.fichas} subtitulo={parceiro} />
      <Painel>
        <Vazio
          titulo={tela === 'disponibilidade' && !pausas ? 'A consulta de pausas está no ERP do parceiro.' : entrada.titulo}
          acao={
            <Link className={classeDeBotao('secundario')} href={base + (pausas ? '/integracoes/itens-pausados' : '/fichas')}>
              {pausas ? 'Consultar itens pausados' : 'Ver fichas técnicas'}
            </Link>
          }
        >
          {entrada.descricao}
        </Vazio>
      </Painel>
    </>
  );
}
