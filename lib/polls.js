'use strict';

// Enquetes da talk, usadas pelo server.js.
// Enquetes na ordem em que aparecem na talk.
const POLLS = [
  {
    id: 'nos',
    question: 'Você se preocupa com os nós onde rodam os seus containers?',
    options: [
      { id: 'sim', label: 'Sim, faço hardening e patch dos nós' },
      { id: 'sem-processo', label: 'Me preocupo, mas não tenho processo' },
      { id: 'infra', label: 'Isso é com o time de infra' },
      { id: 'nunca', label: 'Só utilizo' },
    ],
  },
  {
    id: 'bottlerocket',
    question: 'Você já conhece o Bottlerocket?',
    options: [
      { id: 'nunca', label: 'Nunca ouvi falar' },
      { id: 'ouvi', label: 'Já ouvi falar, mas nunca usei' },
      { id: 'lab', label: 'Já testei em lab' },
      { id: 'prod', label: 'Uso em produção' },
    ],
  },
  {
    id: 'funciona',
    question: 'Você sabe como ele funciona e qual problema resolve?',
    options: [
      { id: 'sei', label: 'Sim, sei explicar os dois' },
      { id: 'problema', label: 'Sei o problema, mas não como funciona' },
      { id: 'vaga', label: 'Tenho só uma ideia vaga' },
      { id: 'nao', label: 'Não, vim descobrir aqui' },
    ],
  },
];
const POLL_BY_ID = new Map(POLLS.map((p) => [p.id, p]));

// Monta o resultado de uma enquete a partir dos votos (lista de optionIds).
function snapshot(poll, open, votes, myVote) {
  const counts = Object.fromEntries(poll.options.map((o) => [o.id, 0]));
  for (const v of votes) if (v in counts) counts[v]++;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const snap = { id: poll.id, question: poll.question, open, total, options: poll.options.map((o) => ({ ...o, count: counts[o.id] })) };
  if (myVote !== undefined) snap.myVote = myVote || null;
  return snap;
}

module.exports = { POLLS, POLL_BY_ID, snapshot };
