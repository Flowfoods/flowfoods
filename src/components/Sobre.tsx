import { CREDENCIAIS } from '@/lib/constants';
import { Etiqueta, Secao, Titulo } from './ui';

// Quase todas as fotos são prints do Instagram com etiquetas de carrossel nas
// bordas. Os recortes escondem isso: a 5 (quase quadrada) em 16:10 perde o
// topo, onde está a etiqueta; a 3 (larga) em 4:3 perde as laterais, onde
// estão as duas. A 2 é limpa. As fotos 1, 4 e 6 ficam de fora.
const FOTOS = [
  { src: '/images/galeria/foto-5.jpg', alt: 'Rodolfo no palco do Fórum de Restaurantes do iFood' },
  { src: '/images/galeria/foto-3.jpg', alt: 'Workshop no Fórum de Restaurantes' },
  { src: '/images/galeria/foto-2.jpg', alt: 'Equipe de cozinha treinada em campo' },
];

// Encontro de novembro/2026 do Fórum de Restaurantes do iFood (data e nome
// conferidos na placa de conselheiro). Fotos de câmera escolhidas pelo Rodolfo,
// 1200x800 e sem metadados, todas em 3:2 (as duas da placa recortadas para isso).
// A primeira é a do grupo: ocupa um bloco 2x2 no desktop e a largura toda no celular.
const FOTOS_ENCONTRO = [
  {
    src: '/images/galeria/foto-8.jpg',
    alt: 'Grupo do encontro do Fórum de Restaurantes em frente ao logo do iFood, com Rodolfo na segunda fileira',
  },
  { src: '/images/galeria/foto-10.jpg', alt: 'Rodolfo falando durante o encontro, em sala' },
  { src: '/images/galeria/foto-9.jpg', alt: 'Rodolfo, com a camiseta da FlowFoods, conversando no credenciamento' },
  { src: '/images/galeria/foto-11.jpg', alt: 'Rodolfo mostrando a placa de Conselheiro do Fórum de Restaurantes do iFood' },
  {
    src: '/images/galeria/foto-12.jpg',
    alt: 'Placa de Conselheiro do Fórum de Restaurantes do iFood, encontro de novembro de 2026',
  },
];

/** Quem conduz. Credenciais que se conferem, sem adjetivo. */
export default function Sobre() {
  return (
    <Secao id="sobre" className="bg-papel">
      <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:gap-16">
        <div>
          <Etiqueta>Quem conduz</Etiqueta>
          <Titulo>Rodolfo Cavalcante opera delivery todo dia. A consultoria vem daí.</Titulo>
          <div className="mt-6 space-y-4 text-base leading-relaxed text-ink-3">
            <p>
              Chef de formação, passou pelo salão, pela cozinha e pela gestão antes de virar
              consultor. Hoje cuida do delivery, da fidelidade e da IA de uma rede carioca com 16
              lojas e 5 marcas, e senta no conselho do Fórum de Restaurantes do iFood.
            </p>
            <p>
              A FlowFoods é o jeito de levar essa rotina para restaurantes independentes: o que
              funciona numa rede, no tamanho que cabe numa casa.
            </p>
          </div>

          <ul className="mt-8 divide-y divide-ink/10 border-y border-ink/10">
            {CREDENCIAIS.map((c) => (
              <li key={c} className="py-3 text-[15px] text-ink">
                {c}
              </li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-2 gap-3 self-start">
          {FOTOS.map((f, i) => (
            <figure key={f.src} className={`overflow-hidden border border-ink/10 bg-surface p-1.5 ${i === 0 ? 'col-span-2' : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={f.src}
                alt={f.alt}
                loading="lazy"
                className={`w-full object-cover ${i === 0 ? 'aspect-[16/10]' : 'aspect-[4/3]'}`}
              />
            </figure>
          ))}
          <p className="col-span-2 text-[11px] uppercase tracking-[0.16em] text-ink-5">
            Fórum de Restaurantes do iFood · Workshops · Operação
          </p>
        </div>
      </div>

      <div className="mt-12 border-t border-ink/10 pt-8">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {FOTOS_ENCONTRO.map((f, i) => (
            <figure
              key={f.src}
              className={`overflow-hidden border border-ink/10 bg-surface p-1.5 ${i === 0 ? 'col-span-2 lg:row-span-2' : ''}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={f.src}
                alt={f.alt}
                width={1200}
                height={800}
                loading="lazy"
                className={`aspect-[3/2] w-full object-cover ${i === 0 ? 'lg:aspect-auto lg:h-full' : ''}`}
              />
            </figure>
          ))}
        </div>
        <p className="mt-3 text-[11px] uppercase tracking-[0.16em] text-ink-5">
          Fórum de Restaurantes do iFood · Encontro de novembro de 2026
        </p>
      </div>
    </Secao>
  );
}
