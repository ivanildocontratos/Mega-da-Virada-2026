import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = 'Ocorreu uma falha inesperada ao carregar esta área.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error && parsed.operationType) {
        if (parsed.error.toLowerCase().includes('permission')) {
          readable = 'Você não possui permissão para acessar ou alterar este registro.';
        } else if (parsed.error.toLowerCase().includes('quota')) {
          readable = 'O limite diário de operações do banco de dados foi atingido. Tente novamente mais tarde.';
        } else {
          readable = 'Não foi possível concluir a comunicação com o banco de dados agora.';
        }
      }
    } catch {
      if (error.message && error.message.length < 180) {
        readable = error.message;
      }
    }
    return { hasError: true, message: readable };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary capturou erro:', error, errorInfo);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#071A12] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#DFE5E1] rounded-2xl p-8 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-xl bg-[#FEF3F2] text-[#B42318] inline-flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-semibold text-[#063B2D]">Algo saiu do previsto</h1>
            <p className="text-sm text-[#4A5D56] mt-2 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="focus-ring mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#063B2D] rounded-xl hover:bg-[#0A5A43] transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Recarregar página
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
