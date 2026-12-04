export const STAGES = [
  ['briefing', 'Briefing'],
  ['gravacao', 'Gravação'],
  ['edicao', 'Edição'],
  ['mixagem', 'Mixagem'],
  ['masterizacao', 'Masterização'],
  ['entrega', 'Entrega'],
  ['concluido', 'Concluído'],
];
export const STAGE_LABEL = Object.fromEntries(STAGES);

// Tarefas sugeridas ao criar um projeto
export const DEFAULT_TASKS = [
  'Alinhar referências e objetivo com o artista',
  'Gravar as faixas',
  'Editar e organizar as takes',
  'Mixagem (versão 1)',
  'Ajustes da mixagem com o artista',
  'Masterização',
  'Entregar os arquivos finais',
];
