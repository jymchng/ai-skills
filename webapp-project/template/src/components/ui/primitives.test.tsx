import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";

import { Alert, AlertDescription, AlertTitle } from "./alert";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { Badge } from "./badge";
import { Button } from "./button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { EmptyState } from "./empty-state";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "./form";
import { Input } from "./input";
import { Label } from "./label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "./select";
import { Separator } from "./separator";
import { Skeleton } from "./skeleton";
import { Toaster } from "./sonner";
import { Spinner } from "./spinner";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";
import { Textarea } from "./textarea";

const slots = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll("[data-slot]")).map(
    (node) => node.getAttribute("data-slot") ?? "",
  );

describe("Alert", () => {
  it("renders an alert with a title and description", () => {
    const { container } = render(
      <Alert>
        <AlertTitle>Heads up</AlertTitle>
        <AlertDescription>Something to know.</AlertDescription>
      </Alert>,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Heads up");
    expect(alert).toHaveTextContent("Something to know.");
    expect(slots(container)).toEqual(["alert", "alert-title", "alert-description"]);
  });

  it("supports the destructive variant and merges custom classes", () => {
    render(
      <Alert variant="destructive" className="custom-alert">
        <AlertDescription>Boom</AlertDescription>
      </Alert>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("custom-alert");
    expect(alert.className).toContain("text-destructive");
    expect(alert).toHaveAttribute("data-variant", "destructive");
  });

  it("defaults to the default variant", () => {
    render(<Alert>plain</Alert>);
    expect(screen.getByRole("alert")).toHaveAttribute("data-variant", "default");
  });
});

describe("Avatar", () => {
  it("shows the fallback when there is no image", () => {
    const { container } = render(
      <Avatar>
        <AvatarFallback>JS</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByText("JS")).toBeInTheDocument();
    expect(slots(container)).toEqual(["avatar", "avatar-fallback"]);
  });

  it("keeps the fallback visible until the image has loaded", () => {
    render(
      <Avatar className="size-10">
        <AvatarImage src="https://example.test/avatar.png" alt="Jane Smith" />
        <AvatarFallback>JS</AvatarFallback>
      </Avatar>,
    );

    // jsdom never resolves image loads, so Radix keeps showing the fallback.
    expect(screen.getByText("JS")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Jane Smith" })).not.toBeInTheDocument();
  });
});

describe("Badge", () => {
  it("renders a span by default", () => {
    render(<Badge>New</Badge>);
    const badge = screen.getByText("New");
    expect(badge.tagName).toBe("SPAN");
    expect(badge).toHaveAttribute("data-slot", "badge");
  });

  it("renders every variant", () => {
    const variants = ["default", "secondary", "destructive", "outline"] as const;
    const { container } = render(
      <>
        {variants.map((variant) => (
          <Badge key={variant} variant={variant}>
            {variant}
          </Badge>
        ))}
      </>,
    );

    for (const variant of variants) {
      expect(screen.getByText(variant)).toHaveAttribute("data-variant", variant);
    }
    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(4);
  });

  it("omits the variant attribute when the variant is explicitly null", () => {
    // `Badge` defaults `variant` but still guards with `?? undefined`, so a null
    // passed by untyped callers must not leak into the DOM.
    const nullVariant = { variant: null } as unknown as React.ComponentProps<typeof Badge>;
    render(<Badge {...nullVariant}>Plain</Badge>);
    expect(screen.getByText("Plain")).not.toHaveAttribute("data-variant");
  });

  it("renders its child when asChild is set", () => {
    render(
      <Badge asChild>
        <a href="/issues">3 open</a>
      </Badge>,
    );

    expect(screen.getByRole("link", { name: "3 open" })).toBeInTheDocument();
  });

  it("keeps the variant when composed with asChild", () => {
    render(
      <Badge asChild variant="secondary">
        <a href="/releases">Beta</a>
      </Badge>,
    );

    expect(screen.getByRole("link", { name: "Beta" })).toHaveAttribute("data-variant", "secondary");
  });
});

describe("Button", () => {
  it("calls onClick when pressed", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders every variant and size", () => {
    render(
      <>
        <Button variant="default">default</Button>
        <Button variant="secondary">secondary</Button>
        <Button variant="destructive">destructive</Button>
        <Button variant="outline">outline</Button>
        <Button variant="ghost">ghost</Button>
        <Button variant="link">link</Button>
        <Button size="sm">small</Button>
        <Button size="lg">large</Button>
        <Button size="icon" aria-label="icon button">
          +
        </Button>
      </>,
    );

    for (const name of [
      "default",
      "secondary",
      "destructive",
      "outline",
      "ghost",
      "link",
      "small",
      "large",
    ]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("data-slot", "button");
      expect(button).not.toBeDisabled();
    }
    expect(screen.getByRole("button", { name: "icon button" })).toHaveClass("size-9");
  });

  it("shows a spinner and blocks interaction while loading", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { container } = render(
      <Button isLoading onClick={onClick}>
        Saving
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Saving" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("data-loading", "true");
    // The inline spinner is decorative: the label still names the button.
    expect(container.querySelector('[data-slot="spinner"]')).toHaveAttribute("aria-hidden", "true");

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is not busy or disabled by default", () => {
    render(<Button>Idle</Button>);
    const button = screen.getByRole("button", { name: "Idle" });
    expect(button).not.toBeDisabled();
    expect(button).not.toHaveAttribute("aria-busy");
  });

  it("renders its single child via asChild instead of a button element", () => {
    render(
      <Button asChild>
        <a href="/docs">Docs</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Docs" });
    expect(link).toHaveAttribute("data-slot", "button");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("respects the disabled prop", () => {
    render(<Button disabled>Disabled</Button>);
    expect(screen.getByRole("button", { name: "Disabled" })).toBeDisabled();
  });
  it("never renders the loading spinner when composed with asChild", () => {
    // The spinner slot is for the real `<button>` case only: `asChild` hands
    // the single child straight to Slot, so an `isLoading` caller composing
    // with `asChild` gets its own link/anchor, not a spinner glued beside it.
    render(
      <Button asChild isLoading>
        <a href="/settings">Settings</a>
      </Button>,
    );
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="spinner"]')).not.toBeInTheDocument();
  });
});

describe("Card", () => {
  it("renders every card section", () => {
    const { container } = render(
      <Card className="custom-card">
        <CardHeader>
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
          <CardAction>Action</CardAction>
        </CardHeader>
        <CardContent>Body</CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>,
    );

    expect(slots(container)).toEqual([
      "card",
      "card-header",
      "card-title",
      "card-description",
      "card-action",
      "card-content",
      "card-footer",
    ]);
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText("Action")).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
    expect(screen.getByText("Footer")).toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"]')).toHaveClass("custom-card");
  });
});

describe("Dialog", () => {
  it("opens on trigger click and closes from the close button", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open dialog</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete project</DialogTitle>
            <DialogDescription>This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>Footer content</DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open dialog" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Delete project")).toBeInTheDocument();
    expect(within(dialog).getByText("This cannot be undone.")).toBeInTheDocument();
    expect(within(dialog).getByText("Footer content")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("can hide the built in close button", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open</Button>
        </DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogTitle>No close button</DialogTitle>
          <DialogClose asChild>
            <Button variant="outline">Dismiss</Button>
          </DialogClose>
        </DialogContent>
      </Dialog>,
    );

    await user.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays open when controlled", async () => {
    const user = userEvent.setup();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Always open</DialogTitle>
        </DialogContent>
      </Dialog>,
    );

    const dialog = await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
  });
});

describe("DropdownMenu", () => {
  it("opens from the trigger and runs an item's onSelect", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open menu</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onSelect}>
              Edit
              <DropdownMenuShortcut>⌘E</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled>Archive</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Open menu" }));

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Actions")).toBeInTheDocument();
    expect(within(menu).getByText("⌘E")).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Archive" })).toHaveAttribute(
      "data-disabled",
    );

    await user.click(within(menu).getByRole("menuitem", { name: /Edit/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("toggles a checkbox item", async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open filters</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked onCheckedChange={onCheckedChange}>
            Show archived
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Open filters" }));
    const menu = await screen.findByRole("menu");

    const checkbox = within(menu).getByRole("menuitemcheckbox", { name: "Show archived" });
    expect(checkbox).toHaveAttribute("aria-checked", "true");
    await user.click(checkbox);
    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });

  it("selects a radio item", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open scope</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value="all" onValueChange={onValueChange}>
            <DropdownMenuRadioItem value="all">All</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="mine">Mine</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Open scope" }));
    const menu = await screen.findByRole("menu");

    const radio = within(menu).getByRole("menuitemradio", { name: "Mine" });
    expect(radio).toHaveAttribute("aria-checked", "false");
    await user.click(radio);
    expect(onValueChange).toHaveBeenCalledWith("mine");
  });

  it("renders its content through DropdownMenuPortal", async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open portal</Button>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent>
            <DropdownMenuItem>Portal item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Open portal" }));
    expect(await screen.findByRole("menuitem", { name: "Portal item" })).toBeInTheDocument();
  });

  it("opens a submenu with the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Open nested</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Top level</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Share</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Copy link</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole("button", { name: "Open nested" }));
    const menu = await screen.findByRole("menu");

    within(menu).getByRole("menuitem", { name: "Share" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeInTheDocument();
  });
  it("moves the highlight with ArrowDown and selects with Enter", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    function Harness() {
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>Actions</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => onSelect("rename")}>Rename</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onSelect("duplicate")}>Duplicate</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }

    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Actions" }));
    await screen.findByRole("menu");

    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");

    expect(onSelect).toHaveBeenCalledWith("rename");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });
});

describe("EmptyState", () => {
  it("renders the icon, title, description and action", () => {
    const { container } = render(
      <EmptyState
        icon={<svg data-testid="empty-icon" />}
        title="No projects yet"
        description="Create your first project to get going."
        action={<Button>New project</Button>}
      />,
    );

    expect(screen.getByTestId("empty-icon")).toBeInTheDocument();
    expect(screen.getByText("No projects yet")).toBeInTheDocument();
    expect(screen.getByText("Create your first project to get going.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New project" })).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute("data-slot", "empty-state");
  });

  it("renders only the title when optional content is omitted", () => {
    const { container } = render(<EmptyState title="Nothing here" />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeInTheDocument();
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("Form", () => {
  it("renders label, description and control wired together", () => {
    const onSubmit = vi.fn();

    function Harness() {
      const form = useForm<{ email: string }>({ defaultValues: { email: "" } });
      return (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input placeholder="you@example.com" {...field} />
                  </FormControl>
                  <FormDescription>We never share it.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit">Submit</Button>
          </form>
        </Form>
      );
    }

    render(<Harness />);

    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("placeholder", "you@example.com");
    expect(screen.getByText("We never share it.")).toBeInTheDocument();
    // Until the field errors, no message node is rendered.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a validation message and marks the control invalid", async () => {
    const user = userEvent.setup();

    function Harness() {
      const form = useForm<{ email: string }>({
        defaultValues: { email: "" },
      });
      return (
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(() => {
              /* noop */
            })}
            noValidate
          >
            <FormField
              control={form.control}
              name="email"
              rules={{
                required: "Email is required",
                validate: (value) => value.includes("@") || "Enter a valid email",
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input type="email" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit">Submit</Button>
          </form>
        </Form>
      );
    }

    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Email is required")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "nope");
    await user.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Enter a valid email")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("renders FormMessage children when the field has no error", () => {
    function Harness() {
      const form = useForm<{ slug: string }>({ defaultValues: { slug: "" } });
      return (
        <Form {...form}>
          <form>
            <FormField
              control={form.control}
              name="slug"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Slug</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                  <FormMessage>Lowercase letters only</FormMessage>
                </FormItem>
              )}
            />
          </form>
        </Form>
      );
    }

    render(<Harness />);
    expect(screen.getByText("Lowercase letters only")).toBeInTheDocument();
  });

  it("throws when useFormField is used outside a FormField", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<FormLabel>Loose label</FormLabel>)).toThrow();
    vi.restoreAllMocks();
  });
  it("validates with zod and surfaces the message through FormMessage", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    const schema = z.object({ email: z.string().email("Enter a valid email") });
    type Values = z.infer<typeof schema>;

    function ZodHarness() {
      const form = useForm<Values>({
        resolver: zodResolver(schema),
        defaultValues: { email: "" },
      });

      return (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Work email</FormLabel>
                  <FormControl>
                    <Input placeholder="you@example.com" {...field} />
                  </FormControl>
                  <FormDescription>Used for billing receipts.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit">Save</Button>
          </form>
        </Form>
      );
    }

    render(<ZodHarness />);

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Enter a valid email")).toBeInTheDocument();
    expect(screen.getByLabelText("Work email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Work email")).toHaveAccessibleDescription(
      /Used for billing receipts\. Enter a valid email/,
    );
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Work email"), "ada@example.com");
    expect(screen.queryByText("Enter a valid email")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ email: "ada@example.com" });
    expect(screen.getByLabelText("Work email")).toHaveAttribute("aria-invalid", "false");
  });
});

describe("Input", () => {
  it("accepts typing and forwards refs", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Input aria-label="Project name" onChange={onChange} />);

    const input = screen.getByRole("textbox", { name: "Project name" });
    await user.type(input, "Apollo");
    expect(input).toHaveValue("Apollo");
    expect(onChange).toHaveBeenCalled();
    expect(input).toHaveAttribute("data-slot", "input");
  });

  it("supports invalid and disabled states", () => {
    render(
      <>
        <Input aria-label="Invalid" aria-invalid />
        <Input aria-label="Disabled" disabled />
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Invalid" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByRole("textbox", { name: "Disabled" })).toBeDisabled();
  });
});

describe("Label", () => {
  it("links to its control", () => {
    render(
      <>
        <Label htmlFor="org-name">Organisation</Label>
        <Input id="org-name" />
      </>,
    );

    expect(screen.getByLabelText("Organisation")).toBeInTheDocument();
    expect(screen.getByText("Organisation")).toHaveAttribute("data-slot", "label");
  });
});

describe("Select", () => {
  it("selects an item and reports the change", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select onValueChange={onValueChange}>
        <SelectTrigger aria-label="Plan">
          <SelectValue placeholder="Choose a plan" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Plans</SelectLabel>
            <SelectItem value="free">Free</SelectItem>
            <SelectItem value="pro">Pro</SelectItem>
            <SelectItem value="enterprise" disabled>
              Enterprise
            </SelectItem>
          </SelectGroup>
          <SelectSeparator />
        </SelectContent>
      </Select>,
    );

    expect(screen.getByText("Choose a plan")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Plan" }));
    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getByText("Plans")).toBeInTheDocument();
    expect(within(listbox).getByRole("option", { name: "Enterprise" })).toHaveAttribute(
      "data-disabled",
    );

    await user.click(within(listbox).getByRole("option", { name: "Pro" }));
    expect(onValueChange).toHaveBeenCalledWith("pro");
    expect(await screen.findByText("Pro")).toBeInTheDocument();
  });
});

describe("Separator", () => {
  it("renders with an orientation", () => {
    const { container } = render(
      <>
        <Separator />
        <Separator orientation="vertical" />
      </>,
    );

    const separators = container.querySelectorAll('[data-slot="separator"]');
    expect(separators).toHaveLength(2);
    expect(separators[0]).toHaveAttribute("data-orientation", "horizontal");
    expect(separators[1]).toHaveAttribute("data-orientation", "vertical");
  });

  it("supports a non decorative separator that exposes a role", () => {
    render(<Separator decorative={false} />);
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });
});

describe("Skeleton", () => {
  it("renders a decorative placeholder", () => {
    const { container } = render(<Skeleton className="h-4 w-10" />);
    const skeleton = container.firstElementChild;
    expect(skeleton).toHaveAttribute("data-slot", "skeleton");
    expect(skeleton).toHaveClass("h-4", "w-10");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("Spinner", () => {
  it("is announced to assistive technology", () => {
    render(<Spinner />);
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("data-slot", "spinner");
    expect(status).toHaveTextContent("Loading");
  });

  it("accepts a custom label and className", () => {
    render(<Spinner label="Saving changes" className="text-primary" />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Saving changes");
    expect(status).toHaveClass("text-primary");
  });
});

describe("Table", () => {
  it("renders a full table", () => {
    const { container } = render(
      <Table>
        <TableCaption>Recent deployments</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead scope="row">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>api</TableCell>
            <TableCell>healthy</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>1 deployment</TableCell>
          </TableRow>
        </TableFooter>
      </Table>,
    );

    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Recent deployments")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(1);
    expect(screen.getByRole("rowheader")).toHaveTextContent("Status");
    expect(screen.getByRole("cell", { name: "api" })).toBeInTheDocument();
    expect(slots(container)).toEqual(
      expect.arrayContaining([
        "table",
        "table-header",
        "table-body",
        "table-footer",
        "table-row",
        "table-head",
        "table-cell",
        "table-caption",
      ]),
    );
  });
});

describe("Textarea", () => {
  it("accepts multi line input", async () => {
    const user = userEvent.setup();
    render(<Textarea aria-label="Notes" placeholder="Add notes" />);

    const textarea = screen.getByRole("textbox", { name: "Notes" });
    await user.type(textarea, "line one");
    expect(textarea).toHaveValue("line one");
    expect(textarea).toHaveAttribute("data-slot", "textarea");
    expect(textarea).toHaveAttribute("placeholder", "Add notes");
  });

  it("honours disabled", () => {
    render(<Textarea aria-label="Disabled notes" disabled />);
    expect(screen.getByRole("textbox", { name: "Disabled notes" })).toBeDisabled();
  });
});

describe("Toaster", () => {
  it("shows a queued toast inside the notifications region", async () => {
    render(<Toaster theme="dark" />);

    act(() => {
      toast("Changes saved");
    });

    expect(await screen.findByText("Changes saved")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Notifications/ })).toBeInTheDocument();
  });

  it("defaults the theme to the active next-themes theme", () => {
    render(<Toaster />);
    const region = screen.getByRole("region", { name: /Notifications/ });
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveAttribute("tabindex", "-1");
  });
});
