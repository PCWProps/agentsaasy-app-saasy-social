// Compatibility entry point for other SaaSy applications. The editor owns its
// sign-in session. No bearer token or profile data travels in the launch URL.
export function mountGravatarEditor(container) {
  const link = document.createElement("a");
  link.href = "https://app.agentsaasy.com/social/gravatar";
  link.textContent = "Open Gravatar in SaaSy Social";
  container.append(link);
  return () => link.remove();
}
