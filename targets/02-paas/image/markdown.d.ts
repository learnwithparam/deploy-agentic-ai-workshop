// The app imports a markdown file as text. next build needs to be told its type.
declare module "*.md" {
  const text: string;
  export default text;
}
