export function SectionShell({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="bg-white"
      style={{ borderRadius: 14, border: "0.5px solid #e8e8e6", padding: 28 }}
    >
      <div className="flex items-center gap-3 mb-5">
        <div className="text-primary">{icon}</div>
        <div>
          <h2 className="text-lg font-bold text-foreground">{title}</h2>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}
