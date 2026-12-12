import RatingStars from '../rating/RatingStars';
import { usePlayerRating } from '../rating/RatingProvider';

/** Pięć mini-gwiazdek pod imieniem zawodnika na listach (mecz, grupa). Bez danych nic nie pokazuje. */
export default function MemberRating({ id }: { id?: string | null }) {
  const rating = usePlayerRating(id)?.rating;
  if (rating === undefined) return null;
  return <span className="slm-member-rating"><RatingStars rating={rating} size={13} flat /></span>;
}
