import { Component, type ReactNode } from 'react';
import { Button } from './ui.tsx';

/** Shown instead of a blank page if a screen breaks. React offers this only to class components. */
export class CrashScreen extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="mx-auto max-w-md space-y-4 px-4 py-16">
        <h1>This page stopped working</h1>
        <p className="text-soft">
          Anything you already saved is safe. Load the page again to carry on.
        </p>
        <Button onClick={() => window.location.assign('/')}>Load again</Button>
      </main>
    );
  }
}
