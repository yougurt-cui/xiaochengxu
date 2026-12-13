const FACTOR_ICONS = {
  bowl: '/static/assistant/community/bowl.svg',
  paw: '/static/assistant/community/paw.svg',
  feeder: '/static/assistant/community/feeder.svg',
  gut: '/static/assistant/community/gut.svg',
  bug: '/static/assistant/community/bug.svg',
  spark: '/static/assistant/community/spark.svg',
  pulse: '/static/assistant/community/gut.svg',
};

const SOLUTION_ICONS = {
  bowl: '/static/assistant/community/bowl.svg',
  clock: '/static/assistant/community/clock.svg',
  scale: '/static/assistant/community/scale.svg',
  probiotic: '/static/assistant/community/probiotic.svg',
  shield: '/static/assistant/community/shield.svg',
  clean: '/static/assistant/community/spark.svg',
  vet: '/static/assistant/community/shield.svg',
};

function clampRate(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100, Math.round(num));
}

function buildViewState(overview) {
  if (!overview || overview.status !== 'ready') {
    return { ready: false, factors: [], solutions: [] };
  }
  const factors = (Array.isArray(overview.factors) ? overview.factors : [])
    .filter((item) => item && item.label)
    .slice(0, 5)
    .map((item) => {
      const rate = clampRate(item.rate);
      return {
        ...item,
        rate,
        barWidth: rate > 0 ? Math.max(8, rate) : 0,
        iconSrc: FACTOR_ICONS[item.icon] || FACTOR_ICONS.spark,
      };
    });
  const solutions = (Array.isArray(overview.solutions) ? overview.solutions : [])
    .filter((item) => item && item.label)
    .slice(0, 4)
    .map((item) => ({
      ...item,
      improvement_rate: clampRate(item.improvement_rate),
      iconSrc: SOLUTION_ICONS[item.icon] || SOLUTION_ICONS.bowl,
    }));
  return {
    ready: factors.length > 0 || solutions.length > 0,
    factors,
    solutions,
  };
}

Component({
  properties: {
    overview: {
      type: Object,
      value: null,
      observer(overview) {
        this.setData(buildViewState(overview));
      },
    },
  },
  data: {
    ready: false,
    factors: [],
    solutions: [],
  },
  lifetimes: {
    attached() {
      if (this.properties.overview && !this.data.ready) {
        this.setData(buildViewState(this.properties.overview));
      }
    },
  },
});
