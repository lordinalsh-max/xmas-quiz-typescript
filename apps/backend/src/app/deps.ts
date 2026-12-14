import type { GameRepository } from '../data/gameRepository.ts';
import type { LibraryRepository } from '../data/libraryRepository.ts';
import type { QuizRepository } from '../data/quizRepository.ts';
import type { Broadcaster, Clock, HostKeyVerifier, IdSource, Log, MediaStore } from '../ports.ts';

/** Everything the application layer needs, injected. Built once per Lambda container. */
export interface AppDeps {
  readonly quizzes: QuizRepository;
  readonly games: GameRepository;
  readonly library: LibraryRepository;
  readonly broadcaster: Broadcaster;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly hostKey: HostKeyVerifier;
  readonly media: MediaStore;
  readonly log: Log;
}
