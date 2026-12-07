// A deterministic stand-in for the model, used only by the browser tests so
// they are fast, free and repeatable. The app itself never imports this file.
export const fakeModel = {
  async run(lesson, brief) {
    const specific = /action items?/i.test(brief);
    return {
      text: specific
        ? '- Priya: chase the vendor quote by Wed\n- Sam: first draft of the Q3 deck\n- Lee: ask legal about the launch date'
        : 'The team discussed a late vendor quote, the Q3 deck and the launch date, which is waiting on legal.',
      model: 'fake',
      cost: 0,
    };
  },
  async diagnose({ prompt }) {
    return {
      reasons: ["Your prompt didn't say what shape you wanted, so the AI likely picked a paragraph."],
      rewrite: `${prompt.replace(/\.$/, '')} as 3 action items, each with an owner.`,
      caveat: 'Check the owners against your notes before you send it.',
      cost: 0,
    };
  },
  async judge({ judgeCriteria, codeResults }) {
    const codePassed = codeResults.every((r) => r.pass);
    return {
      results: judgeCriteria.map((c) => ({ id: c.id, pass: c.id === 'facts' ? true : codePassed, note: codePassed ? '' : 'No owners listed' })),
      feedback: codePassed
        ? 'Asking for 3 action items with owners did the work.'
        : "Your brief didn't say what shape you wanted, so you got a paragraph.",
      try_adding: codePassed ? '' : 'as 3 action items, each with an owner',
      cost: 0,
    };
  },
};
