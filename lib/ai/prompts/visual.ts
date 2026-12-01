/**
 * Direções de arte. Cada post sai numa direção diferente das últimas usadas na conta,
 * para o feed não virar a mesma foto (mesma pessoa, mesma pose, mesmo notebook) repetida.
 */
export type VisualDirection = {
  id: string;
  /** Como a cena é feita. */
  prompt: string;
  /** A cena tem uma pessoa em destaque (recebe um perfil de pessoa sorteado). */
  person: boolean;
  /** Mostra telas de software: só entra para negócios de tecnologia. */
  tech?: boolean;
};

export const VISUAL_DIRECTIONS: readonly VisualDirection[] = [
  {
    id: "product-screen",
    person: false,
    tech: true,
    prompt:
      "Produto em destaque: close de um notebook ou monitor numa mesa real, com a tela ocupando boa parte da imagem e mostrando a interface de um software de gestão ligado ao tema e ao produto do negócio (agenda, painel com gráficos de barras e linhas, tabela financeira, lista de clientes). Interface plana e moderna, fundo claro, bem legível, como print de um SaaS de verdade; sem brilho, sem holograma.",
  },
  {
    id: "phone-hand",
    person: false,
    prompt:
      "Celular na mão, em primeiro plano e bem nítido, mostrando a tela de um aplicativo ligado ao tema (mensagem no WhatsApp, notificação, agenda do dia, pedido, painel com um número grande). Fundo desfocado do ambiente do negócio. Interface plana e realista.",
  },
  {
    id: "dashboard-graphic",
    person: false,
    tech: true,
    prompt:
      "Arte gráfica de dados, sem foto: um painel limpo com um número grande em destaque e um gráfico simples (barras, linha ou rosca) que ilustre o tema, em estilo flat de apresentação de SaaS, sobre fundo de cor sólida da marca.",
  },
  {
    id: "type-poster",
    person: false,
    prompt:
      "Peça tipográfica, sem foto: o texto é o protagonista, grande, sobre um fundo de cor sólida da marca, com um único elemento gráfico simples ligado ao tema (um ícone de linha, um objeto recortado do negócio, uma seta de gráfico subindo).",
  },
  {
    id: "flat-illustration",
    person: false,
    prompt:
      "Ilustração editorial flat em vetor, com 2 ou 3 cores da marca e formas geométricas, mostrando a ideia do tema (etapas de um processo, peças que se encaixam, antes e depois de uma rotina, números virando gráfico). Sem degradê e sem 3D.",
  },
  {
    id: "before-after-split",
    person: false,
    tech: true,
    prompt:
      "Composição dividida em duas metades: à esquerda o jeito antigo (papéis, planilha bagunçada, post-its, agenda de papel), à direita o jeito organizado (tela limpa de um sistema com o mesmo conteúdo arrumado). Foto real de cima ou de frente.",
  },
  {
    id: "flat-lay",
    person: false,
    prompt:
      "Foto de cima (flat lay) com objetos reais do negócio e do tema, bem organizados: celular ou tablet, papéis, ferramentas e produtos do ramo, café. Luz natural, objetos reais, composição geométrica com espaço livre para o texto.",
  },
  {
    id: "front-desk",
    person: true,
    prompt:
      "Foto real do balcão ou da recepção do negócio em funcionamento, plano aberto: a pessoa da cena atende um cliente, com tablet, computador ou produto na mão. Ambiente claro, gente de verdade, movimento.",
  },
  {
    id: "team-meeting",
    person: true,
    prompt:
      "Foto real de uma pequena reunião de equipe (2 a 4 pessoas de idades e perfis diferentes) em volta de uma mesa ou tela com números e planos do negócio. Plano médio, pessoas conversando e apontando para a tela, não posando.",
  },
  {
    id: "over-shoulder",
    person: true,
    tech: true,
    prompt:
      "Foto por cima do ombro da pessoa da cena, mostrando o que ela vê na tela: a interface do sistema ou aplicativo do negócio com informações ligadas ao tema. O rosto quase não aparece; o foco está na tela e nas mãos.",
  },
  {
    id: "walking-phone",
    person: true,
    prompt:
      "Foto real e espontânea da pessoa da cena em movimento pelo ambiente do negócio, olhando o celular e resolvendo algo. Plano americano, luz natural, sensação de rotina corrida e sob controle.",
  },
  {
    id: "portrait-confident",
    person: true,
    prompt:
      "Retrato editorial da pessoa da cena, confiante e sorrindo de leve, em pé no ambiente do negócio, com um objeto do dia a dia do ramo na mão. Enquadramento vertical, fundo com profundidade.",
  },
];

/**
 * Quem aparece na cena: varia papel, gênero, idade e aparência. O papel é adaptado ao ramo
 * (a regra vai no prompt), para não sair sempre a mesma pessoa de jaleco.
 */
export const PEOPLE: readonly string[] = [
  "pessoa do atendimento, mulher negra de uns 25 anos, cabelo cacheado preso",
  "gestora de uns 40 anos, mulher branca, cabelo curto, blazer",
  "dono do negócio, homem pardo de uns 55 anos, cabelo grisalho, camisa polo",
  "profissional que atende os clientes, mulher descendente de asiáticos de uns 35 anos",
  "pessoa do financeiro, homem negro de uns 30 anos, óculos, camisa de manga dobrada",
  "profissional que atende os clientes, mulher parda de uns 45 anos, cabelo longo",
  "coordenador da equipe, homem branco de uns 28 anos, barba curta, camiseta e crachá",
  "cliente do negócio, mulher de uns 60 anos, cabelo branco, roupa casual",
];

/** O negócio vende tecnologia (software, app, plataforma): libera as cenas com telas do produto. */
export function isTechBusiness(text: string): boolean {
  return /\b(software|sistema|app|aplicativo|plataforma|saas|tecnologia|ia|intelig[eê]ncia artificial|automa[cç][aã]o|crm|erp|digital)\b/i.test(text);
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export type Visual = { direction: VisualDirection; person: string | null };

/**
 * Escolhe a direção de arte do post: uma que não esteja entre as `recent` (mais recentes
 * primeiro), girando pela semente para não seguir sempre a mesma ordem. A pessoa também
 * evita as últimas usadas.
 */
export function pickVisual(seed: string, recent: { direction?: string | null; person?: string | null }[] = [], opts: { tech?: boolean } = {}): Visual {
  const h = hash(seed);
  const pool = VISUAL_DIRECTIONS.filter((d) => opts.tech || !d.tech);
  const n = pool.length;
  const usedDirections = recent.map((r) => r.direction).filter(Boolean);
  // Evita as últimas (até metade do catálogo); se todas foram usadas, a menos recente ganha
  const avoid = new Set(usedDirections.slice(0, Math.floor(n / 2)));
  let direction = pool[h % n];
  for (let k = 0; k < n; k++) {
    const d = pool[(h + k) % n];
    if (!avoid.has(d.id)) {
      direction = d;
      break;
    }
  }
  // Sequência de pessoas e telas alternada: depois de duas cenas com pessoa, vem uma sem
  const lastTwoPeople = recent.slice(0, 2).every((r) => VISUAL_DIRECTIONS.find((d) => d.id === r.direction)?.person) && recent.length >= 2;
  if (lastTwoPeople && direction.person) {
    const alt = pool.filter((d) => !d.person && !avoid.has(d.id));
    if (alt.length) direction = alt[h % alt.length];
  }
  let person: string | null = null;
  if (direction.person) {
    const usedPeople = new Set(recent.map((r) => r.person).filter(Boolean).slice(0, Math.floor(PEOPLE.length / 2)));
    const start = (h >>> 8) % PEOPLE.length;
    person = PEOPLE[start];
    for (let k = 0; k < PEOPLE.length; k++) {
      const p = PEOPLE[(start + k) % PEOPLE.length];
      if (!usedPeople.has(p)) {
        person = p;
        break;
      }
    }
  }
  return { direction, person };
}
