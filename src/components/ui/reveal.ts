const behavior = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ? ('auto' as const) : ('smooth' as const);

// Leva a pessoa ao formulário que acabou de ser preenchido por uma ação feita em outro ponto da tela.
export function revealForm(form: HTMLElement | null) {
  requestAnimationFrame(() => {
    // Quem já começou a preencher não pode perder o campo em que está.
    if (!form || form.contains(document.activeElement)) return;
    (form.closest('.panel') ?? form).scrollIntoView({ block: 'start', behavior: behavior() });
    form
      .querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled)')
      ?.focus({ preventScroll: true });
  });
}

// Rola só o necessário para o painel recém-aberto caber na tela.
export function revealPanel(panel: HTMLElement | null) {
  panel?.scrollIntoView({ block: 'nearest', behavior: behavior() });
}

export type Comparison = 'stores' | 'periods';
const panels = new Map<Comparison, HTMLElement>();
let pending: Comparison | null = null;
function show(panel: HTMLElement) {
  requestAnimationFrame(() => {
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'start', behavior: behavior() });
  });
}
// Leva à comparação pedida, que pode já estar na tela ou só aparecer depois dos dados da página.
export function revealComparison(kind: Comparison) {
  const panel = panels.get(kind);
  pending = panel ? null : kind;
  if (panel) show(panel);
}
export const comparisonRef = (kind: Comparison) => (panel: HTMLElement | null) => {
  if (!panel) return;
  panels.set(kind, panel);
  if (pending === kind) {
    pending = null;
    show(panel);
  }
  return () => {
    panels.delete(kind);
  };
};
