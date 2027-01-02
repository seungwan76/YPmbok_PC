import { MindmapNode, BRANCH_COLORS } from './mindmapParser.ts';

export type LayoutDirection = 'right' | 'left';
export type LayoutMode = 'balanced' | 'tree';

export interface PositionedNode {
  node: MindmapNode;
  x: number;
  y: number;
  width: number;
  height: number;
  subtreeHeight: number;
  color: string;
  isRoot: boolean;
  direction: LayoutDirection;
  children: PositionedNode[];
  parentX?: number;
  parentY?: number;
  connectorX?: number;
  connectorY?: number;
}

export interface ConnectionLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  direction: LayoutDirection;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export const HORIZONTAL_GAP = 76;
export const SIBLING_VERTICAL_GAP = 10;
export const BRANCH_VERTICAL_GAP = 18;
export const QUICK_ACTION_POPUP_CLEARANCE = 38;
export const OVERDUE_BADGE_TOP_CLEARANCE = 24;
export const OVERDUE_RING_BOTTOM_CLEARANCE = 8;

/**
 * Estimate visual text width accounting for wider Korean/CJK characters
 * and stripping markdown bold markers (**).
 */
export function estimateTextVisualLength(rawText: string): number {
  const clean = rawText.replace(/\*\*|~~/g, '');
  let visualUnits = 0;
  for (const ch of clean) {
    const code = ch.charCodeAt(0);
    // CJK, Hangul, Emojis take ~1.75x width of standard ASCII
    if (code > 0x7f) {
      visualUnits += 1.75;
    } else {
      visualUnits += 1;
    }
  }
  return visualUnits;
}

/**
 * Wrap text into lines based on visual character width (CJK/Korean aware)
 * without any artificial line-count truncation so long texts never overflow.
 */
export function wrapTextByVisualWidth(
  rawText: string,
  maxVisualUnitsPerLine: number = 28
): string[] {
  const clean = rawText.replace(/\*\*|~~/g, '').trim();
  if (!clean) return [''];

  const safeLimit = Math.max(6, maxVisualUnitsPerLine);
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) {
      lines.push('');
      continue;
    }

    const words = trimmedPara.split(/\s+/);
    let currentLine = '';
    let currentUnits = 0;

    for (const word of words) {
      const wordUnits = estimateTextVisualLength(word);

      if (!currentLine) {
        if (wordUnits <= safeLimit) {
          currentLine = word;
          currentUnits = wordUnits;
        } else {
          // Hard-wrap a single token that exceeds one full line
          let chunk = '';
          let chunkUnits = 0;
          for (const ch of word) {
            const chUnits = ch.charCodeAt(0) > 0x7f ? 1.75 : 1;
            if (chunk && chunkUnits + chUnits > safeLimit) {
              lines.push(chunk);
              chunk = ch;
              chunkUnits = chUnits;
            } else {
              chunk += ch;
              chunkUnits += chUnits;
            }
          }
          currentLine = chunk;
          currentUnits = chunkUnits;
        }
      } else if (currentUnits + 1 + wordUnits <= safeLimit) {
        currentLine += ` ${word}`;
        currentUnits += 1 + wordUnits;
      } else {
        lines.push(currentLine);
        if (wordUnits <= safeLimit) {
          currentLine = word;
          currentUnits = wordUnits;
        } else {
          let chunk = '';
          let chunkUnits = 0;
          for (const ch of word) {
            const chUnits = ch.charCodeAt(0) > 0x7f ? 1.75 : 1;
            if (chunk && chunkUnits + chUnits > safeLimit) {
              lines.push(chunk);
              chunk = ch;
              chunkUnits = chUnits;
            } else {
              chunk += ch;
              chunkUnits += chUnits;
            }
          }
          currentLine = chunk;
          currentUnits = chunkUnits;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [''];
}

/**
 * Calculate accurate node box dimensions (width & dynamic height) so text of any
 * length wraps cleanly inside the node without overflowing or overlapping adjacent nodes.
 */
export function measureNodeDimensions(
  node: MindmapNode,
  isRoot: boolean
): { width: number; height: number; textLines: number } {
  const titleUnits = estimateTextVisualLength(node.text);
  const noteMaxUnits = node.note
    ? Math.max(...node.note.split(/\r?\n/).map((l) => estimateTextVisualLength(l))) * 0.8
    : 0;
  const visualUnits = Math.max(titleUnits, noteMaxUnits);
  const pxPerUnit = isRoot ? 9.0 : node.level === 1 ? 8.2 : 7.6;
  const rawPixelWidth = visualUnits * pxPerUnit;

  const minWidth = isRoot ? 220 : node.level === 1 ? 180 : 155;
  const isVeryLongText = visualUnits > 55;
  const maxWidth = isRoot
    ? isVeryLongText
      ? 360
      : 330
    : node.level === 1
    ? isVeryLongText
      ? 310
      : 280
    : isVeryLongText
    ? 300
    : 270;

  // Padding + collapse button/badge + grip icon + accent border
  const horizontalChrome = isRoot ? 60 : node.children.length > 0 ? 64 : 48;
  // 1.10x buffer ensures single-line nodes have enough width for word spacing & bold weights
  const bufferedPixelWidth = rawPixelWidth * 1.1;

  const width = Math.max(
    minWidth,
    Math.min(maxWidth, Math.ceil(bufferedPixelWidth + horizontalChrome))
  );

  // Actual horizontal space taken by padding (px-3 = 24px), drag handle (~10px), and optional collapse button (~24px)
  const wrapHorizontalChrome = isRoot ? 36 : node.children.length > 0 ? 58 : 34;
  const usableTextWidth = Math.max(96, width - wrapHorizontalChrome);
  // Effective pixel width per visual unit when browser wraps text (14px / 12px / 11.5px font)
  const wrapPxPerUnit = isRoot ? 8.0 : node.level === 1 ? 6.9 : 6.5;
  const maxVisualUnitsPerLine = Math.max(12, usableTextWidth / wrapPxPerUnit);
  const wrappedLines = wrapTextByVisualWidth(node.text, maxVisualUnitsPerLine);
  const textLines = Math.max(1, wrappedLines.length);

  const lineHeight = isRoot ? 19 : node.level === 1 ? 16.5 : 15.8;
  const verticalPadding = isRoot ? 10 : 8;

  let noteHeight = 0;
  if (node.note && node.note.trim()) {
    const noteLines = wrapTextByVisualWidth(
      node.note,
      maxVisualUnitsPerLine * 1.15
    ).length;
    noteHeight = noteLines * 12.5 + 2;
  }
  if (node.images && node.images.length > 0) {
    noteHeight += 42;
  }

  const minHeight = isRoot ? 26 : 22;
  const computedHeight = Math.ceil(
    Math.max(minHeight, verticalPadding + textLines * lineHeight + noteHeight)
  );

  return {
    width,
    height: computedHeight,
    textLines,
  };
}

/**
 * Partition main branches into right and left groups for a visually balanced
 * mindmap layout while preserving top-to-bottom reading order on each side.
 */
function partitionBranchesBalanced<T extends { subtreeHeight: number }>(
  branches: T[]
): { rightBranches: T[]; leftBranches: T[] } {
  if (branches.length <= 1) {
    return { rightBranches: branches, leftBranches: [] };
  }

  const totalHeight = branches.reduce((acc, b) => acc + b.subtreeHeight, 0);
  const targetRightHeight = totalHeight / 2;

  const rightBranches: T[] = [];
  const leftBranches: T[] = [];
  let currentRightHeight = 0;

  branches.forEach((branch, idx) => {
    // Always put the first branch on the right, then fill right side until ~half total height
    if (
      idx === 0 ||
      (currentRightHeight + branch.subtreeHeight * 0.55 <= targetRightHeight &&
        rightBranches.length < Math.ceil(branches.length / 2) + 1)
    ) {
      rightBranches.push(branch);
      currentRightHeight += branch.subtreeHeight;
    } else {
      leftBranches.push(branch);
    }
  });

  // Ensure at least 1 branch on left if there are >= 2 branches
  if (leftBranches.length === 0 && rightBranches.length >= 2) {
    const moved = rightBranches.pop()!;
    leftBranches.push(moved);
  }

  return { rightBranches, leftBranches };
}

/**
 * Compute non-overlapping, column-aligned hierarchical layout for the Mindmap tree.
 * Supports both 'tree' (all branches flow right) and 'balanced' (left-right balanced mindmap).
 */
export function computeMindmapLayout(
  root: MindmapNode,
  mode: LayoutMode = 'tree',
  measuredHeights?: Record<string, number>,
  extraBottomSpaces?: Record<string, number>,
  extraTopSpaces?: Record<string, number>
): {
  rootItem: PositionedNode;
  flatNodes: PositionedNode[];
  connections: ConnectionLine[];
  bounds: BoundingBox;
} {
  // Tracks nodes that need extra blank clearance above/below them (e.g. overdue/search badge pills
  // above and selected quick-action popup or outer focus ring below) so node cards stay centered
  // against their base band while adjacent sibling nodes shift cleanly out of the way.
  const spaceMeta = new Map<
    string,
    { baseBand: number; topOverflow: number; bottomOverflow: number }
  >();
  // Tracks intrinsic subtree height WITHOUT transient overlay clearances (selection quick-action
  // popup, focus ring, overdue/search badge) so selecting a node never flips Level-1 branches
  // between the left and right sides in balanced mode.
  const baseSubtreeHeights = new Map<string, number>();

  // Step 1: Build recursive measurement tree and compute exact subtree heights
  function buildMeasuredTree(
    node: MindmapNode,
    level: number,
    inheritedColor: string,
    indexInParent: number,
    direction: LayoutDirection
  ): PositionedNode {
    const isRoot = level === 0;
    const color =
      node.color ||
      (level === 1
        ? BRANCH_COLORS[indexInParent % BRANCH_COLORS.length]
        : inheritedColor);

    const estimated = measureNodeDimensions(node, isRoot);
    const width = estimated.width;
    const minHeight = isRoot ? 26 : 22;
    const domHeight = measuredHeights?.[node.id] ?? 0;
    const height =
      domHeight > 0
        ? Math.max(minHeight, Math.ceil(domHeight))
        : estimated.height;
    const extraTop = Math.max(0, extraTopSpaces?.[node.id] ?? 0);
    const extraBottom = Math.max(0, extraBottomSpaces?.[node.id] ?? 0);

    if (node.collapsed || node.children.length === 0) {
      baseSubtreeHeights.set(node.id, height);
      const subtreeHeight = extraTop + height + extraBottom;
      if (extraTop > 0 || extraBottom > 0) {
        spaceMeta.set(node.id, {
          baseBand: height,
          topOverflow: extraTop,
          bottomOverflow: extraBottom,
        });
      }
      return {
        node,
        x: 0,
        y: 0,
        width,
        height,
        subtreeHeight,
        color,
        isRoot,
        direction,
        children: [],
      };
    }

    const childItems = node.children.map((child, idx) =>
      buildMeasuredTree(child, level + 1, color, idx, direction)
    );

    const verticalGap = level === 0 ? BRANCH_VERTICAL_GAP : SIBLING_VERTICAL_GAP;
    const totalChildrenHeight = childItems.reduce(
      (sum, c, i) => sum + c.subtreeHeight + (i > 0 ? verticalGap : 0),
      0
    );
    const baseChildrenHeight = childItems.reduce(
      (sum, c, i) =>
        sum +
        (baseSubtreeHeights.get(c.node.id) ?? c.subtreeHeight) +
        (i > 0 ? verticalGap : 0),
      0
    );

    // Subtree height must be at least as tall as the node itself plus any top/bottom overlay overflow
    const baseBand = Math.max(height, totalChildrenHeight);
    baseSubtreeHeights.set(node.id, Math.max(height, baseChildrenHeight));
    const topOverflow =
      extraTop > 0 ? Math.max(0, (height - baseBand) / 2 + extraTop) : 0;
    const bottomOverflow =
      extraBottom > 0 ? Math.max(0, (height - baseBand) / 2 + extraBottom) : 0;
    const subtreeHeight = topOverflow + baseBand + bottomOverflow;
    if (topOverflow > 0 || bottomOverflow > 0) {
      spaceMeta.set(node.id, { baseBand, topOverflow, bottomOverflow });
    }

    return {
      node,
      x: 0,
      y: 0,
      width,
      height,
      subtreeHeight,
      color,
      isRoot,
      direction,
      children: childItems,
    };
  }

  const rootItem = buildMeasuredTree(root, 0, '#2563eb', 0, 'right');

  // Step 2: Determine left vs right branches
  let rightBranches: PositionedNode[] = [];
  let leftBranches: PositionedNode[] = [];

  if (mode === 'balanced' && rootItem.children.length >= 2) {
    const partitioned = partitionBranchesBalanced(
      rootItem.children.map((b) => ({
        item: b,
        subtreeHeight: baseSubtreeHeights.get(b.node.id) ?? b.subtreeHeight,
      }))
    );
    rightBranches = partitioned.rightBranches.map((p) => p.item);
    leftBranches = partitioned.leftBranches.map((p) => p.item);

    // Mark left branches and their descendants with 'left' direction
    const setDirectionRecursive = (item: PositionedNode, dir: LayoutDirection) => {
      item.direction = dir;
      item.children.forEach((c) => setDirectionRecursive(c, dir));
    };
    leftBranches.forEach((b) => setDirectionRecursive(b, 'left'));
    rightBranches.forEach((b) => setDirectionRecursive(b, 'right'));
  } else {
    rightBranches = rootItem.children;
  }

  // Step 3: Compute maximum node width at each depth level per side
  // so nodes at the same hierarchy level align cleanly into vertical columns!
  const rightLevelMaxWidths = new Map<number, number>();
  const leftLevelMaxWidths = new Map<number, number>();

  function collectMaxWidths(
    item: PositionedNode,
    depth: number,
    map: Map<number, number>
  ) {
    const prev = map.get(depth) || 0;
    if (item.width > prev) {
      map.set(depth, item.width);
    }
    item.children.forEach((c) => collectMaxWidths(c, depth + 1, map));
  }

  rightBranches.forEach((b) => collectMaxWidths(b, 1, rightLevelMaxWidths));
  leftBranches.forEach((b) => collectMaxWidths(b, 1, leftLevelMaxWidths));

  // Precompute column X offsets for each depth
  const rightColumnX = new Map<number, number>();
  const leftColumnRightEdgeX = new Map<number, number>();

  const rootX = mode === 'balanced' ? 1200 : 80;
  let currentRightX = rootX + rootItem.width + HORIZONTAL_GAP;
  for (let d = 1; d <= 12; d++) {
    rightColumnX.set(d, currentRightX);
    const colW = rightLevelMaxWidths.get(d) || 200;
    currentRightX += colW + HORIZONTAL_GAP;
  }

  let currentLeftRightEdge = rootX - HORIZONTAL_GAP;
  for (let d = 1; d <= 12; d++) {
    leftColumnRightEdgeX.set(d, currentLeftRightEdge);
    const colW = leftLevelMaxWidths.get(d) || 200;
    currentLeftRightEdge -= colW + HORIZONTAL_GAP;
  }

  // Step 4: Position subtrees on Right and Left sides with guaranteed vertical non-overlap
  const rightTotalHeight =
    rightBranches.reduce(
      (sum, b, i) => sum + b.subtreeHeight + (i > 0 ? BRANCH_VERTICAL_GAP : 0),
      0
    ) || rootItem.height;

  const leftTotalHeight =
    leftBranches.reduce(
      (sum, b, i) => sum + b.subtreeHeight + (i > 0 ? BRANCH_VERTICAL_GAP : 0),
      0
    ) || rootItem.height;

  const overallHeight = Math.max(rootItem.height, rightTotalHeight, leftTotalHeight);
  const topOriginY = 80;

  // Position Root at the vertical center of the overall layout
  rootItem.x = rootX;
  rootItem.y = topOriginY + (overallHeight - rootItem.height) / 2;
  rootItem.subtreeHeight = overallHeight;

  function assignSubtreePositions(
    item: PositionedNode,
    depth: number,
    bandStartY: number,
    parentConnectorX: number,
    parentConnectorY: number
  ) {
    // Vertically center the node inside its base band (excluding reserved badge/popup clearance)
    const meta = spaceMeta.get(item.node.id);
    const topOffset = meta ? meta.topOverflow : 0;
    const contentBand = meta ? meta.baseBand : item.subtreeHeight;
    item.y = bandStartY + topOffset + (contentBand - item.height) / 2;
    item.parentX = parentConnectorX;
    item.parentY = parentConnectorY;

    if (item.direction === 'right') {
      item.x = rightColumnX.get(depth) ?? parentConnectorX + HORIZONTAL_GAP;
      item.connectorX = item.x;
      item.connectorY = item.y + item.height / 2;
    } else {
      const rightEdge =
        leftColumnRightEdgeX.get(depth) ?? parentConnectorX - HORIZONTAL_GAP;
      item.x = rightEdge - item.width;
      item.connectorX = item.x + item.width;
      item.connectorY = item.y + item.height / 2;
    }

    if (item.children.length === 0) return;

    const childGap = SIBLING_VERTICAL_GAP;
    const childrenSpan = item.children.reduce(
      (sum, c, i) => sum + c.subtreeHeight + (i > 0 ? childGap : 0),
      0
    );

    // Center the children block vertically within this item's base band
    let currentChildY = bandStartY + topOffset + (contentBand - childrenSpan) / 2;

    const outX = item.direction === 'right' ? item.x + item.width : item.x;
    const outY = item.y + item.height / 2;

    for (const child of item.children) {
      assignSubtreePositions(child, depth + 1, currentChildY, outX, outY);
      currentChildY += child.subtreeHeight + childGap;
    }
  }

  // Assign Right Branches
  let currentRightY = topOriginY + (overallHeight - rightTotalHeight) / 2;
  const rootRightOutX = rootItem.x + rootItem.width;
  const rootRightOutY = rootItem.y + rootItem.height / 2;

  for (const branch of rightBranches) {
    assignSubtreePositions(branch, 1, currentRightY, rootRightOutX, rootRightOutY);
    currentRightY += branch.subtreeHeight + BRANCH_VERTICAL_GAP;
  }

  // Assign Left Branches
  let currentLeftY = topOriginY + (overallHeight - leftTotalHeight) / 2;
  const rootLeftOutX = rootItem.x;
  const rootLeftOutY = rootItem.y + rootItem.height / 2;

  for (const branch of leftBranches) {
    assignSubtreePositions(branch, 1, currentLeftY, rootLeftOutX, rootLeftOutY);
    currentLeftY += branch.subtreeHeight + BRANCH_VERTICAL_GAP;
  }

  // Step 5: Flatten nodes, build connectors, and compute bounding box
  const flatNodes: PositionedNode[] = [];
  const connections: ConnectionLine[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  function traverse(item: PositionedNode) {
    flatNodes.push(item);

    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x + item.width > maxX) maxX = item.x + item.width;
    if (item.y + item.height > maxY) maxY = item.y + item.height;

    if (
      item.parentX !== undefined &&
      item.parentY !== undefined &&
      item.connectorX !== undefined &&
      item.connectorY !== undefined
    ) {
      connections.push({
        id: `${item.node.id}_conn`,
        x1: item.parentX,
        y1: item.parentY,
        x2: item.connectorX,
        y2: item.connectorY,
        color: item.color,
        direction: item.direction,
      });
    }

    item.children.forEach(traverse);
  }

  traverse(rootItem);

  const bounds: BoundingBox = {
    minX: minX === Infinity ? 0 : minX,
    minY: minY === Infinity ? 0 : minY,
    maxX: maxX === -Infinity ? 300 : maxX,
    maxY: maxY === -Infinity ? 200 : maxY,
    width: maxX > minX ? maxX - minX : 300,
    height: maxY > minY ? maxY - minY : 200,
  };

  return { rootItem, flatNodes, connections, bounds };
}

/**
 * Detect if any two positioned nodes overlap in 2D space (including optional margin).
 * Used by unit tests to guarantee zero node overlap.
 */
export function findOverlappingNodePairs(
  nodes: PositionedNode[],
  margin: number = 4
): [PositionedNode, PositionedNode][] {
  const overlaps: [PositionedNode, PositionedNode][] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];

      const horizontalOverlap =
        a.x - margin < b.x + b.width + margin &&
        a.x + a.width + margin > b.x - margin;
      const verticalOverlap =
        a.y - margin < b.y + b.height + margin &&
        a.y + a.height + margin > b.y - margin;

      if (horizontalOverlap && verticalOverlap) {
        overlaps.push([a, b]);
      }
    }
  }
  return overlaps;
}

export type ArrowNavDirection = 'up' | 'down' | 'left' | 'right';

/**
 * Find the best adjacent visible node when navigating with keyboard arrow keys.
 * Works seamlessly across both `balanced` (left/right branches) and `tree` layouts.
 */
export function findAdjacentNodeInDirection(
  nodes: PositionedNode[],
  currentNodeId: string,
  direction: ArrowNavDirection
): string | null {
  const current = nodes.find((n) => n.node.id === currentNodeId);
  if (!current || nodes.length <= 1) return null;

  const curCx = current.x + current.width / 2;
  const curCy = current.y + current.height / 2;

  const isHorizontal = direction === 'left' || direction === 'right';

  if (isHorizontal) {
    const dirSign = direction === 'right' ? 1 : -1;

    // 1. Prefer direct child lying on the target side
    if (current.children.length > 0) {
      const sideChildren = current.children.filter((c) => {
        const cCx = c.x + c.width / 2;
        return dirSign > 0 ? cCx > curCx : cCx < curCx;
      });
      if (sideChildren.length > 0) {
        sideChildren.sort((a, b) => a.y - b.y);
        return sideChildren[0].node.id;
      }
    }

    // 2. Prefer direct parent lying on the target side (e.g. moving toward root)
    const parent = nodes.find((n) =>
      n.children.some((c) => c.node.id === currentNodeId)
    );
    if (parent) {
      const pCx = parent.x + parent.width / 2;
      if ((dirSign > 0 && pCx > curCx) || (dirSign < 0 && pCx < curCx)) {
        return parent.node.id;
      }
    }

    // 3. Fallback: nearest node strictly in the target horizontal half-plane
    let bestId: string | null = null;
    let bestScore = Infinity;
    for (const candidate of nodes) {
      if (candidate.node.id === currentNodeId) continue;
      const cCx = candidate.x + candidate.width / 2;
      const cCy = candidate.y + candidate.height / 2;
      const dx = (cCx - curCx) * dirSign;
      if (dx <= 10) continue;
      const dy = Math.abs(cCy - curCy);
      const score = dx + dy * 2.5;
      if (score < bestScore) {
        bestScore = score;
        bestId = candidate.node.id;
      }
    }
    return bestId;
  }

  // Vertical navigation (up / down)
  // Step 1: Prefer the immediately adjacent visible sibling under the same parent
  const dirSign = direction === 'down' ? 1 : -1;
  const parentNode = nodes.find((n) =>
    n.children.some((c) => c.node.id === currentNodeId)
  );
  if (parentNode && parentNode.children.length > 1) {
    const sameSideSiblings = parentNode.children
      .filter((c) => c.direction === current.direction)
      .sort((a, b) => a.y - b.y);
    const siblingIdx = sameSideSiblings.findIndex(
      (c) => c.node.id === currentNodeId
    );
    const targetSiblingIdx = siblingIdx + dirSign;
    if (
      siblingIdx >= 0 &&
      targetSiblingIdx >= 0 &&
      targetSiblingIdx < sameSideSiblings.length
    ) {
      return sameSideSiblings[targetSiblingIdx].node.id;
    }
  }

  // Collect ancestors & descendants of `current` so vertical cross-branch jumps
  // don't awkwardly bounce into the node's own parent or children
  const excludedIds = new Set<string>([currentNodeId]);
  const collectDescendants = (item: PositionedNode) => {
    for (const c of item.children) {
      excludedIds.add(c.node.id);
      collectDescendants(c);
    }
  };
  collectDescendants(current);

  let walkId: string | null = currentNodeId;
  while (walkId) {
    const anc = nodes.find((n) => n.children.some((c) => c.node.id === walkId));
    if (!anc) break;
    excludedIds.add(anc.node.id);
    walkId = anc.node.id;
  }

  // Step 2: Among visible nodes strictly above/below (excluding self/ancestors/descendants),
  // prefer nodes on the same side with level <= current.node.level (smallest dy, tie-break dx),
  // so moving up/down across branches stays at the same or shallower depth instead of diving
  // into a deeper leaf of a neighboring branch.
  let bestSameSideLeqId: string | null = null;
  let bestSameSideLeqDy = Infinity;
  let bestSameSideLeqDx = Infinity;

  let bestSameSideAnyId: string | null = null;
  let bestSameSideAnyDy = Infinity;
  let bestSameSideAnyDx = Infinity;

  let bestAnyId: string | null = null;
  let bestAnyDy = Infinity;
  let bestAnyDx = Infinity;

  for (const candidate of nodes) {
    if (excludedIds.has(candidate.node.id)) continue;
    const cCx = candidate.x + candidate.width / 2;
    const cCy = candidate.y + candidate.height / 2;
    const dy = (cCy - curCy) * dirSign;
    if (dy <= 4) continue;
    const dx = Math.abs(cCx - curCx);

    if (dy < bestAnyDy - 0.5 || (Math.abs(dy - bestAnyDy) <= 0.5 && dx < bestAnyDx)) {
      bestAnyDy = dy;
      bestAnyDx = dx;
      bestAnyId = candidate.node.id;
    }

    const sameSide =
      current.isRoot ||
      candidate.isRoot ||
      candidate.direction === current.direction;
    if (sameSide) {
      if (
        dy < bestSameSideAnyDy - 0.5 ||
        (Math.abs(dy - bestSameSideAnyDy) <= 0.5 && dx < bestSameSideAnyDx)
      ) {
        bestSameSideAnyDy = dy;
        bestSameSideAnyDx = dx;
        bestSameSideAnyId = candidate.node.id;
      }

      if (candidate.node.level <= current.node.level) {
        if (
          dy < bestSameSideLeqDy - 0.5 ||
          (Math.abs(dy - bestSameSideLeqDy) <= 0.5 && dx < bestSameSideLeqDx)
        ) {
          bestSameSideLeqDy = dy;
          bestSameSideLeqDx = dx;
          bestSameSideLeqId = candidate.node.id;
        }
      }
    }
  }

  if (bestSameSideLeqId) return bestSameSideLeqId;
  if (bestSameSideAnyId) return bestSameSideAnyId;

  // Step 3: Crossing sides in balanced mode (no remaining visible node on the same side).
  // Jump to the opposite side's topmost Level-1 branch on ArrowDown (or bottommost on ArrowUp)
  // rather than landing on an arbitrary deep leaf near the same Y coordinate.
  if (!current.isRoot) {
    const oppositeBranches = nodes
      .filter(
        (n) =>
          !excludedIds.has(n.node.id) &&
          !n.isRoot &&
          n.node.level === 1 &&
          n.direction !== current.direction
      )
      .sort((a, b) => a.y - b.y);
    if (oppositeBranches.length > 0) {
      return dirSign > 0
        ? oppositeBranches[0].node.id
        : oppositeBranches[oppositeBranches.length - 1].node.id;
    }
  }

  return bestAnyId;
}

/**
 * Determine whether pressing Left/Right arrow should expand a collapsed node
 * based on which side of the root it lives on:
 * - right branch + ArrowRight -> expand
 * - left branch + ArrowLeft -> expand
 * - collapsed root -> expand on ArrowRight (or ArrowLeft in balanced mode)
 */
export function shouldArrowExpandCollapsedNode(
  positioned: PositionedNode | undefined,
  direction: ArrowNavDirection,
  layoutMode: LayoutMode
): boolean {
  if (!positioned) return false;
  if (direction !== 'left' && direction !== 'right') return false;
  if (positioned.node.children.length === 0 || !positioned.node.collapsed) {
    return false;
  }
  if (positioned.isRoot) {
    return direction === 'right' || layoutMode === 'balanced';
  }
  return (
    (positioned.direction === 'right' && direction === 'right') ||
    (positioned.direction === 'left' && direction === 'left')
  );
}

/**
 * Resolve the first child node ID to focus immediately when expanding a collapsed
 * node via Left/Right arrow key.
 */
export function getExpandedFirstChildId(
  node: MindmapNode,
  direction: ArrowNavDirection,
  layoutMode: LayoutMode
): string | null {
  if (!node.children || node.children.length === 0) return null;
  if (node.level > 0 || layoutMode !== 'balanced' || node.children.length < 2) {
    return node.children[0].id;
  }
  const half = Math.ceil(node.children.length / 2);
  if (direction === 'left') {
    return node.children[half]?.id ?? node.children[0].id;
  }
  return node.children[0].id;
}

/**
 * Determine whether pressing Ctrl + Left/Right arrow targets the inward direction
 * toward the root (collapse current branch & descendants, then select parent):
 * - right branch + Ctrl+ArrowLeft -> true
 * - left branch + Ctrl+ArrowRight -> true
 */
export function shouldCtrlArrowCollapseToParent(
  positioned: PositionedNode | undefined,
  direction: ArrowNavDirection
): boolean {
  if (!positioned || positioned.isRoot) return false;
  if (direction !== 'left' && direction !== 'right') return false;
  return (
    (positioned.direction === 'right' && direction === 'left') ||
    (positioned.direction === 'left' && direction === 'right')
  );
}
