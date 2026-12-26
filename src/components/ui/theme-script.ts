export const themeKey = 'salina-theme';
// Aplica o tema antes da primeira pintura, sem piscar a tela clara.
export const themeScript = `try{document.documentElement.dataset.theme=localStorage.getItem('${themeKey}')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch{document.documentElement.dataset.theme='light'}`;
