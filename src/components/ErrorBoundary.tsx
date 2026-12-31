import { House, RotateCcw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { describeProblem } from '../lib/problems';
import { ErrorState } from './FeedbackStates';
import { btnPrimary, btnSecondary } from './ui';

/** Shows a way to carry on where a crash would otherwise leave an empty page. */
export class ErrorBoundary extends Component<
  {
    /** False inside the app, where the menu is still there to go elsewhere. */
    wholePage?: boolean;
    /** Tries again when this changes, such as on another page. */
    resetKey?: string;
    children: ReactNode;
  },
  { problem: { error: unknown } | null }
> {
  state = { problem: null as { error: unknown } | null };

  static getDerivedStateFromError(error: unknown) {
    return { problem: { error } };
  }

  componentDidUpdate(previous: { resetKey?: string }) {
    if (this.state.problem && previous.resetKey !== this.props.resetKey) {
      this.setState({ problem: null });
    }
  }

  render() {
    const { wholePage = false, children } = this.props;
    const { problem } = this.state;
    if (!problem) return children;
    return (
      <div className={wholePage ? 'min-h-dvh px-4 pt-safe pb-safe grid items-center' : 'px-4 py-16'}>
        <ErrorState
          {...describeProblem(problem.error, navigator.onLine)}
          actions={
            <>
              <button type="button" onClick={() => window.location.reload()} className={btnPrimary}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Reload app
              </button>
              {wholePage && (
                // For when it's this one page that keeps failing.
                <button type="button" onClick={() => window.location.replace('/')} className={btnSecondary}>
                  <House className="w-4 h-4" aria-hidden="true" />
                  Open Home
                </button>
              )}
            </>
          }
        />
      </div>
    );
  }
}
