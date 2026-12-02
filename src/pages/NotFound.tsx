import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import { AuthShell } from "@/components/auth/AuthShell";

// 404 na moldura de acesso do DS Viver de IA (coluna única, sem palco).
const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <AuthShell produto="Prospecta AI" eyebrow="Erro 404" title="Esta página não existe." lead="Ela mudou de endereço ou o link está errado.">
      <a href="/" className="lsf-btn">
        Voltar para o início
      </a>
    </AuthShell>
  );
};

export default NotFound;
