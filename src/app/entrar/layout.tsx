import type { Metadata } from 'next';
import { metadadosPwaErp } from '@/lib/erp/pwa-metadata';
import { RegistroDoPwa } from '@/components/erp/RegistroDoPwa';
import { cookies } from 'next/headers';
import '@/components/erp/tokens.css';
import './entrada.css';
import { COOKIE_TEMA, lerTema } from '@/lib/erp/tema';
import { AssinaturaDaEntrada } from '@/components/erp/ui/AssinaturaDaEntrada';
import { FundoDaEntrada, PausaDoFundo } from '@/components/erp/ui/FundoDaEntrada';

export const metadata: Metadata = {
  ...metadadosPwaErp,
  title: 'Entrar — FlowFoods',
  robots: 'noindex, nofollow, noarchive',
  // O link de primeiro acesso leva o token no endereço: não vaza por Referer para fora do site.
  // `same-origin` mantém essa intenção (nenhum site de fora recebe o endereço) e, ao contrário de
  // `no-referrer`, deixa o navegador mandar o Origin do próprio site nos formulários: sem ele o login
  // sem JavaScript dava 500 (Origin: null recusado pelo Next).
  referrer: 'same-origin',
};

/**
 * Porta única (login unificado): parceiros (ERP) e administração (Barney) entram pela mesma tela. Marca FlowFoods e
 * BARNEY OS centralizadas, "Parceiros · Administração" e, abaixo, a página (o cartão de entrar, a escolha do ambiente ou
 * o link de primeiro acesso). Tokens do ERP e o tema que a pessoa escolheu no app (cookie `ff_tema`, "do aparelho" por
 * padrão).
 *
 * Fundo (decisão 552): a cozinha animada do vídeo de abertura, em tela cheia, atrás de tudo. A capa e o que fica fora dos
 * cartões levam `ff-entrada-cena` (texto claro sobre o vídeo, nos dois temas); os cartões seguem o tema da pessoa. O botão
 * de pausar a animação fecha a coluna: último no Tab, nunca por cima do cartão.
 */
export default async function EntrarLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="ff-app ff-entrada min-h-screen font-sans text-texto" data-tema={lerTema((await cookies()).get(COOKIE_TEMA)?.value)}>
      <RegistroDoPwa />
      <FundoDaEntrada>
        <div className="ff-entrada-coluna">
          <header className="ff-entrada-cabecalho ff-entrada-cena">
            <AssinaturaDaEntrada />
            <p className="text-[17px] leading-snug text-suave sm:text-[19px]">Parceiros · Administração</p>
          </header>
          <main className="w-full">{children}</main>
          <PausaDoFundo />
        </div>
      </FundoDaEntrada>
    </div>
  );
}
