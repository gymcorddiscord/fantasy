import { Link } from 'react-router-dom';

export function Landing() {
    return (
        <main className="page">
            <section className="landing-hero">
                <h1>Fantasy gymnastics for gym fans, by gym fans.</h1>
                <p>
                    Create a team, set your lineup each week across all four events, and see how your
                    picks stack up once the routines are scored.
                </p>
                <div className="cta-row">
                    <Link to="/register" className="gds-button gds-button--primary">
                        Create an account
                    </Link>
                    <Link to="/login" className="gds-button gds-button--secondary">
                        Log In
                    </Link>
                </div>
            </section>
        </main>
    );
}
