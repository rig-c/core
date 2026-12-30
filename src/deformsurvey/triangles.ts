import { CoreInputError } from '../core/index.ts';
import type { SurveyMesh } from '../deformstructure.ts';

/** A04 checks the build. A standalone survey can run without that gate. */
export function checkTriangleIndices(mesh: SurveyMesh): void {
  const vertices = mesh.worldVerticesLength / 2;
  for (let i = 0; i < mesh.triangles.length; i++) {
    const index = mesh.triangles[i];
    if (!Number.isInteger(index) || index < 0 || index >= vertices) {
      throw new CoreInputError(
        `mesh "${mesh.name}" triangle ${Math.floor(i / 3)} has index ${index}; expected an integer in 0..${vertices - 1}`,
      );
    }
  }
}
