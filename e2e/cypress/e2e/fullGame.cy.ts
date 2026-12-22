/**
 * A whole game against a real deployment: the host runs it in the browser exactly as the
 * quizmaster does, while two players (simulated phones, see src/players.ts) join, answer and get
 * their results. Proves CloudFront, both APIs, every Lambda, DynamoDB and the WebSocket
 * fan-out work together.
 *
 * Alice answers both questions right and first. Bob picks the wrong reindeer, then types
 * "snowmen" — one letter off "Snowman", which the free-text matcher forgives.
 */
interface Reveal {
  correct: boolean;
  points: number;
}

describe('a full game', () => {
  afterEach(() => {
    cy.task('closePlayers');
  });

  it('host runs a quiz that two players join and answer', () => {
    cy.task<{ hostKey: string; quizId: string }>('setUpHost').then(({ hostKey }) => {
      // --- Unlock host mode. log:false keeps the passphrase out of the command log.
      cy.visit('/host');
      cy.contains('label', 'Host passphrase').find('input').type(hostKey, { log: false });
      cy.contains('button', 'Unlock').click();

      // --- Start the e2e quiz from the list.
      cy.contains('.quiz-list__item', 'E2E test quiz (automated)')
        .contains('button', 'Start game')
        .click();
      cy.location('pathname').should('match', /^\/host\/game\/.+/);
      cy.contains('Waiting for players to join');
    });

    // --- Players join with the code on the screen; the lobby updates live.
    cy.get('.join-code')
      .invoke('text')
      .then((joinCode) => {
        cy.task('joinPlayers', { joinCode: joinCode.trim(), names: ['Alice', 'Bob'] });
      });
    cy.get('[aria-label="Players"]').should('contain', 'Alice').and('contain', 'Bob');
    cy.contains('2 joined');

    // --- Round intro, then question 1 (multiple choice).
    cy.contains('button', 'Start the quiz').click();
    cy.contains('h1', 'Test round');
    cy.contains('button', 'Show the question').click();
    cy.contains('h1', 'Which reindeer has a red nose?');
    cy.contains('button', 'Open answers').click();
    cy.task('answer', {
      questionIndex: 0,
      answers: {
        Alice: { kind: 'choice', choiceIndex: 1 },
        Bob: { kind: 'choice', choiceIndex: 0 },
      },
    });
    cy.contains('2 of 2 answered');

    cy.contains('button', 'Reveal the answer').click();
    cy.contains('Answer: Rudolph');
    cy.task<Record<string, Reveal>>('reveals', 0).then((r) => {
      expect(r['Alice']?.correct, 'Alice correct').to.equal(true);
      expect(r['Alice']?.points, 'Alice points').to.be.within(1, 100);
      expect(r['Bob'], 'Bob').to.deep.equal({ correct: false, points: 0 });
    });

    cy.contains('button', 'Show scores').click();
    cy.contains('h1', 'Scores');
    cy.get('.standings__row').first().should('contain', 'Alice');

    // --- Question 2 (free text) follows directly: same round.
    cy.contains('button', 'Next').click();
    cy.contains('h1', 'What do you build out of snow?');
    cy.contains('button', 'Open answers').click();
    cy.task('answer', {
      questionIndex: 1,
      answers: {
        Alice: { kind: 'text', text: 'a snowman' },
        Bob: { kind: 'text', text: 'snowmen' },
      },
    });
    cy.contains('button', 'Reveal the answer').click();
    cy.contains('Answer: Snowman');
    cy.task<Record<string, Reveal>>('reveals', 1).then((r) => {
      expect(r['Alice']?.correct, 'Alice correct').to.equal(true);
      expect(r['Bob']?.correct, 'Bob forgiven one typo').to.equal(true);
    });

    // --- End the game (Cypress accepts the confirm() dialog) and check the podium.
    cy.contains('button', 'End game').click();
    cy.contains('h1', 'And the winner is');
    cy.get('.standings__row').should('have.length', 2);
    cy.get('.standings__row').eq(0).should('contain', 'Alice');
    cy.get('.standings__row').eq(1).should('contain', 'Bob');
  });
});
