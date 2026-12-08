/**
 * Adresse hors de l'application. Ce fichier n'est pas un doublon de « (app)/not-found.tsx » : le groupe
 * `(app)` ne peut pas servir une route qui n'appartient à aucun de ses segments, donc sans celui-ci
 * Next rend son « 404: This page could not be found. » en anglais, sans issue. Le contenu est partagé
 * pour qu'une adresse mal tapée et un écran rangé ailleurs se répondent de la même façon.
 */
export { default } from './(app)/not-found';
