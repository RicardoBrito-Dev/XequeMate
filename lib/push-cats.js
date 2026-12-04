// Categorias de aviso (usadas na tela do perfil e no envio)
export const PUSH_CATS = [
  { id: 'sessoes', label: 'Sessões', hint: 'Pedidos, confirmações e cancelamentos de sessão' },
  { id: 'pagamentos', label: 'Pagamentos', hint: 'Pix informado e pagamento confirmado' },
  { id: 'documentos', label: 'Documentos', hint: 'Contratos para assinar, assinados ou recusados' },
  { id: 'faixas', label: 'Faixas e EPs', hint: 'Comentários novos e versões enviadas' },
  { id: 'projetos', label: 'Projetos', hint: 'Mudança de etapa do projeto' },
];
export const PUSH_CAT_IDS = PUSH_CATS.map((c) => c.id);
