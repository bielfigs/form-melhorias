import { z } from 'zod';

const texto = (max) => z.string().trim().max(max);

/* Espelha exatamente o que o front envia (camelCase) e os CHECK do banco.
   Campo aberto: sem limite de caracteres, como pedido. O que segura abuso
   é o teto do corpo da requisição (ver server.js) e o máximo de 10 itens. */
export const respostaSchema = z.object({
  nome:        texto(120).min(2, 'Informe seu nome.'),
  email:       z.union([z.string().trim().email('E-mail inválido.'), z.literal('')]).optional(),
  imobiliaria: texto(120).min(2, 'Informe a imobiliária.'),

  melhorias: z
    .array(z.string().trim().min(1, 'Campos de melhoria não podem ficar em branco.'))
    .min(1, 'Escreva pelo menos um ponto de melhoria.')
    .max(10, 'Máximo de 10 pontos de melhoria.'),

  volumeAnalises: z.enum(['0 a 5', '6 a 10', '11 a 15', '16+'], {
    errorMap: () => ({ message: 'Faixa de análises inválida.' }),
  }),

  nota: z.coerce.number().int().min(0, 'Nota deve ser de 0 a 10.').max(10, 'Nota deve ser de 0 a 10.'),
});

/* Monta o jsonb que a função registrar_resposta() espera.
   A conversão camelCase -> snake_case acontece dentro do SQL. */
export function paraPayloadDoBanco(dados, meta = {}) {
  return {
    nome: dados.nome,
    email: dados.email || '',
    imobiliaria: dados.imobiliaria,
    melhorias: dados.melhorias,
    volumeAnalises: dados.volumeAnalises,
    nota: dados.nota,
    ip: meta.ip || '',
    userAgent: meta.userAgent || '',
  };
}
