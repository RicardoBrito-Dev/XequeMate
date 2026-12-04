// Variáveis que os modelos de documento aceitam: {{nome}}
export const DOC_VARS = [
  ['estudio', 'Nome do estúdio'],
  ['nome', 'Nome completo do artista'],
  ['artista', 'Nome artístico'],
  ['email', 'E-mail do artista'],
  ['valor', 'Valor combinado'],
  ['projeto_frase', 'Projeto (frase: do projeto "X")'],
  ['projeto_titulo', 'Projeto (título: — X)'],
  ['observacoes', 'Observações'],
  ['cidade_data', 'Cidade e data'],
];

export function renderDoc(body, vars) {
  return String(body || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export const DOC_STATUS = {
  rascunho: ['Rascunho', ''],
  enviado: ['Aguardando assinatura', 'warn'],
  assinado: ['Assinado', 'ok'],
  recusado: ['Recusado', 'bad'],
  cancelado: ['Cancelado', ''],
};
