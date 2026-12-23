import { Route, Routes } from 'react-router';
import { Page } from './components/common.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { JoinPage } from './pages/JoinPage.tsx';
import { PlayPage } from './pages/PlayPage.tsx';
import { HostGamePage } from './pages/host/HostGamePage.tsx';
import { HostPage } from './pages/host/HostPage.tsx';
import { LibraryPage } from './pages/host/LibraryPage.tsx';
import { EditQuizPage, NewQuizPage } from './pages/host/QuizEditorPage.tsx';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/join" element={<JoinPage />} />
      <Route path="/play" element={<PlayPage />} />
      <Route path="/host" element={<HostPage />} />
      <Route path="/host/quizzes/new" element={<NewQuizPage />} />
      <Route path="/host/quizzes/:quizId/edit" element={<EditQuizPage />} />
      <Route path="/host/library" element={<LibraryPage />} />
      <Route path="/host/game/:gameId" element={<HostGamePage />} />
      <Route
        path="*"
        element={
          <Page title="Page not found">
            <p className="lead">That page doesn&rsquo;t exist.</p>
          </Page>
        }
      />
    </Routes>
  );
}
