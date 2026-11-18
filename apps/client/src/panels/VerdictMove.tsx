import type { Move } from '@rps-arena/shared/types';
import { MoveIcon } from '../components/pixel-art/icons';

// One side of the result: the sprite on a fixed-height row, then who, the move, and the skin on their own lines, so
// both sides line up however long a name is. The hidden separators make the caption read "You: paper, skin Gold Rock".
export function VerdictMove(props: { who: string; move: Move | undefined; skin: string | undefined; skinName: string | null; lose: boolean; 'data-role'?: string; 'data-skin'?: string }) {
  const { who, move, skin, skinName, lose } = props;
  return (
    <figure className="verdict__move" data-role={props['data-role']} data-skin={props['data-skin']}>
      <div className="verdict__sprite">{move ? <MoveIcon move={move} skin={skin} lose={lose} scale={3} /> : null}</div>
      <figcaption>
        <span className="verdict__who">
          {who}
          <span className="sr-only">: </span>
        </span>
        <span className="verdict__what">{move ?? 'none'}</span>
        {skinName ? (
          <span className="verdict__skin">
            <span className="sr-only">, skin </span>
            {skinName}
          </span>
        ) : null}
      </figcaption>
    </figure>
  );
}
