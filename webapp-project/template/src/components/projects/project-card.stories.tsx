import type { Meta, StoryObj } from "@storybook/nextjs";

import {
  ProjectStatusBadge,
  PROJECT_STATUS_LABELS,
  type ProjectStatus,
} from "@/components/projects/project-status-badge";

const meta = {
  title: "Projects/ProjectStatusBadge",
  component: ProjectStatusBadge,
  tags: ["autodocs"],
  args: {
    status: "active",
  },
  argTypes: {
    status: {
      control: "inline-radio",
      options: Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[],
      description: "Lifecycle state of the project",
    },
    className: {
      control: "text",
    },
  },
} satisfies Meta<typeof ProjectStatusBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Active: Story = {
  args: {
    status: "active",
  },
};

export const Completed: Story = {
  args: {
    status: "completed",
  },
};

export const Archived: Story = {
  args: {
    status: "archived",
  },
};

export const AllStatuses: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      {(Object.keys(PROJECT_STATUS_LABELS) as ProjectStatus[]).map((status) => (
        <ProjectStatusBadge key={status} status={status} />
      ))}
    </div>
  ),
};
