import { useAuth } from '../lib/AuthContext';
import { Scores } from '../components/ScoreSheet';
import '../styles/admin.css';

/** For people who can type in scores and nothing else. Admins have the same sheets in Admin. */
export function TypeScores() {
    const { user } = useAuth();
    return (
        <main className="page page--wide ad">
            <h1 className="ad-title">Type in scores</h1>
            <Scores admin={user?.role === 'admin'} />
        </main>
    );
}
