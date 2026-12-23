import { Link, useLocation } from 'react-router-dom';
import { ChatIcon, FeedbackButton as DSFeedbackButton } from 'gymcord-design-system';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';

/**
 * Button after the footer, rendered once at the app shell level, so it's at
 * the bottom of every route. Auto-captures the current path rather than asking the
 * user to describe where they were. Logged out, it opens the feedback page, which
 * asks for a login.
 */
export function FeedbackButton() {
    const location = useLocation();
    const { user, outsider, loading } = useAuth();
    if (location.pathname === '/feedback') return null; // the page has its own form
    if (loading) return null;
    if (!user && !outsider) {
        return (
            <Link to="/feedback" className="gds-feedback-fab" aria-label="Send feedback">
                <ChatIcon size={20} aria-hidden="true" />
            </Link>
        );
    }
    return (
        <DSFeedbackButton
            currentPath={location.pathname}
            onSubmit={async (path, message) => {
                await api.submitFeedback(path, message);
            }}
        />
    );
}
